import { api } from '../api.js';
import {
  escapeHtml,
  fmtMoney,
  fmtInt,
  fmtDate,
  openPrintWindow,
} from '../utils/format.js';
import {
  toast,
  openModal,
  confirmDialog,
  renderPagination,
  loadingState,
  bindLiveSearch,
  renderSearchableSelect,
  bindSearchableSelect,
  refreshIcons,
} from '../utils/ui.js';

const TH_OFFSET_MS = 7 * 60 * 60 * 1000;

const CATEGORY_META = {
  ASSET: { label: '1. สินทรัพย์ (Asset)', short: 'สินทรัพย์', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', border: 'border-l-emerald-500' },
  LIABILITY: { label: '2. หนี้สิน (Liability)', short: 'หนี้สิน', cls: 'bg-amber-50 text-amber-800 border-amber-200', border: 'border-l-amber-500' },
  EQUITY: { label: '3. ส่วนของเจ้าของ / เงินทุน (Equity)', short: 'เงินทุน', cls: 'bg-purple-50 text-purple-700 border-purple-200', border: 'border-l-purple-500' },
  REVENUE: { label: '4. รายได้ (Revenue)', short: 'รายได้', cls: 'bg-blue-50 text-[#1D4ED8] border-blue-200', border: 'border-l-[#1D4ED8]' },
  EXPENSE: { label: '5. ค่าใช้จ่าย (Expense)', short: 'ค่าใช้จ่าย', cls: 'bg-rose-50 text-rose-700 border-rose-200', border: 'border-l-rose-500' },
};

const SUBCAT_BY_CATEGORY = {
  ASSET: [
    ['CURRENT_ASSET', 'สินทรัพย์หมุนเวียน (เงินสด/ลูกหนี้/ภาษีซื้อ)'],
    ['INVENTORY', 'สินค้าคงเหลือ (สต็อกรถ/อะไหล่)'],
  ],
  LIABILITY: [['CURRENT_LIABILITY', 'หนี้สินหมุนเวียน (เจ้าหนี้/เงินจอง/ภาษีขาย/WHT)']],
  EQUITY: [
    ['OWNER_CAPITAL', 'เงินทุนเจ้าของกิจการ (เครดิต)'],
    ['OWNER_DRAWING', 'เงินถอนใช้ส่วนตัวเจ้าของ (เดบิต)'],
  ],
  REVENUE: [
    ['SALES_REVENUE', 'รายได้จากการขาย (รถ/อะไหล่/ชุดแต่ง)'],
    ['FINANCE_INCOME', 'รายได้ค่าคอม/ค่าจัดไฟแนนซ์'],
    ['SERVICE_REVENUE', 'รายได้ค่าซ่อมและบริการหน้าร้าน'],
  ],
  EXPENSE: [
    ['COGS', 'ต้นทุนขาย (COGS)'],
    ['SELLING_EXPENSE', 'ค่าใช้จ่ายในการขาย (52xx)'],
    ['ADMIN_EXPENSE', 'ค่าใช้จ่ายในการบริหาร (53xx)'],
  ],
};

const ENTRY_TYPE_LABELS = {
  AUTO_PURCHASE: 'รับซื้อ/จ่ายเจ้าหนี้',
  AUTO_PREP_COST: 'ต้นทุนเตรียมรถ/เบิก',
  AUTO_BOOKING: 'รับเงินจอง/มัดจำ',
  AUTO_DELIVERY: 'ส่งมอบรถ (รับรู้รายได้)',
  AUTO_FINANCE_RECEIPT: 'รับเงินไฟแนนซ์/ลูกหนี้',
  AUTO_POS: 'ขายหน้าร้าน POS',
  AUTO_SERVICE_JOB: 'ใบงานช่าง/ซ่อม',
  MANUAL_EXPENSE: 'ค่าใช้จ่ายดำเนินงาน',
  MANUAL_FINANCE_COM: 'ค่าคอม/ค่าจัดไฟแนนซ์',
  MANUAL_EQUITY: 'เงินทุน/ถอนส่วนตัว',
  MANUAL_ADJUSTMENT: 'รายการปรับปรุง/ทั่วไป',
  REVERSAL: 'กลับรายการ (VOID)',
};

const CHANNEL_LABELS = {
  NONE: '-',
  CASH: 'เงินสด',
  BANK_TRANSFER: 'โอนธนาคาร',
  FINANCE: 'ไฟแนนซ์',
  MIXED: 'ผสม',
};

const QUICK_VOID_REASONS = [
  'เลือกหมวดบัญชีผิด',
  'ระบุจำนวนเงินผิดพลาด',
  'บันทึกรายการซ้ำ',
  'ยกเลิกรายการเพื่อบันทึกใหม่',
];

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function getTodayTh() {
  return new Date(Date.now() + TH_OFFSET_MS).toISOString().slice(0, 10);
}

function getCurrentMonthTh() {
  return getTodayTh().slice(0, 7);
}

function calcVatLocal(amount, vatMode) {
  const val = Math.max(0, Number(amount || 0));
  if (vatMode === 'INCLUSIVE') {
    const subtotal = round2(val / 1.07);
    return { subtotal, vatAmount: round2(val - subtotal), grandTotal: round2(val) };
  }
  if (vatMode === 'EXCLUSIVE') {
    const subtotal = round2(val);
    const vatAmount = round2(subtotal * 0.07);
    return { subtotal, vatAmount, grandTotal: round2(subtotal + vatAmount) };
  }
  return { subtotal: round2(val), vatAmount: 0, grandTotal: round2(val) };
}

async function uploadJvAttachment(fileInput, label) {
  if (!fileInput || !fileInput.files || !fileInput.files.length) return [];
  const month = getCurrentMonthTh();
  const up = await api.upload(fileInput.files, 'ACCOUNTING_JV', month, label, label);
  return (up.data || []).map((f) => ({
    fileId: f.fileId,
    fileName: f.originalName || label,
  }));
}

export async function openJournalEntryModal(id, { onChanged = null } = {}) {
  try {
    const res = await api.get(`/api/ledger/entries/${id}`);
    const e = res.data;
    const isVoided = e.status === 'VOIDED';
    const isReversal = e.entryType === 'REVERSAL';

    openModal({
      title: `ใบสำคัญรายวันทั่วไป — ${e.entryNo}`,
      subtitle: `${ENTRY_TYPE_LABELS[e.entryType] || e.entryType} • ${fmtDate(e.entryDate, true)}`,
      size: 'xl',
      bodyHtml: `
        <div class="space-y-4 text-sm">
          ${
            isVoided
              ? `<div class="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2.5 text-rose-800 text-xs">
                   <strong>รายการนี้ถูกยกเลิก (VOIDED) แล้ว</strong> — เหตุผล: ${escapeHtml(e.voidReason || '-')}
                   ${e.reversedByEntryId ? ` • กลับรายการด้วยเลขที่ <button type="button" id="jv-jump-rev" class="font-bold underline tabular-nums">${escapeHtml(e.reversedByEntryId.entryNo)}</button>` : ''}
                 </div>`
              : isReversal && e.reversesEntryId
              ? `<div class="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-amber-900 text-xs">
                   ใบสำคัญกลับรายการ (Reversing Entry) ของเลขที่ <button type="button" id="jv-jump-orig" class="font-bold underline tabular-nums">${escapeHtml(e.reversesEntryId.entryNo)}</button>
                 </div>`
              : ''
          }

          <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs p-3.5 rounded-xl bg-slate-50 border border-slate-200">
            <div class="space-y-1">
              <div><span class="text-slate-500">คำอธิบาย:</span> <strong class="text-slate-900">${escapeHtml(e.description)}</strong></div>
              <div><span class="text-slate-500">คู่ค้า / ลูกค้า / ฝ่าย:</span> <span>${escapeHtml(e.partyName || '-')}</span></div>
              <div><span class="text-slate-500">เอกสารอ้างอิง:</span> <span class="tabular-nums font-medium">${escapeHtml([e.refDocType, e.refDocNo].filter(Boolean).join(' • ') || '-')}</span></div>
            </div>
            <div class="space-y-1">
              <div><span class="text-slate-500">ช่องทางรับ/จ่าย:</span> <span class="font-semibold">${escapeHtml(CHANNEL_LABELS[e.paymentChannel] || e.paymentChannel)}</span></div>
              <div><span class="text-slate-500">ผู้บันทึก:</span> <span>${escapeHtml(e.createdBy?.fullName || '-')}</span></div>
              ${e.salesDealId ? `<div><span class="text-slate-500">ผูกใบขาย (ใบที่ 3):</span> <span class="tabular-nums font-semibold text-[#1D4ED8]">${escapeHtml(e.salesDealId.docNo)}</span></div>` : ''}
              ${e.vehicleId ? `<div><span class="text-slate-500">ผูกคันรถ:</span> <span class="tabular-nums">${escapeHtml(e.vehicleId.brand)} ${escapeHtml(e.vehicleId.modelSnapshot?.modelName || '')} (${escapeHtml(e.vehicleId.vin)})</span></div>` : ''}
            </div>
          </div>

          <div class="rounded-xl border border-slate-200 overflow-hidden">
            <table class="data-table text-xs">
              <thead>
                <tr>
                  <th class="w-24">รหัสบัญชี</th>
                  <th>ชื่อบัญชี</th>
                  <th>คำอธิบายย่อย</th>
                  <th class="text-right w-32">เดบิต (Dr.)</th>
                  <th class="text-right w-32">เครดิต (Cr.)</th>
                </tr>
              </thead>
              <tbody>
                ${(e.lines || [])
                  .map(
                    (l) => `
                  <tr>
                    <td class="font-bold tabular-nums text-[#1D4ED8]">${escapeHtml(l.accountCode)}</td>
                    <td class="${l.credit > 0 ? 'pl-6 text-slate-700' : 'font-semibold text-slate-900'}">${escapeHtml(l.accountName)}</td>
                    <td class="text-slate-500">${escapeHtml(l.memo || '-')}</td>
                    <td class="text-right tabular-nums font-semibold ${l.debit > 0 ? 'text-slate-900' : 'text-slate-300'}">${l.debit > 0 ? '฿' + fmtMoney(l.debit) : '-'}</td>
                    <td class="text-right tabular-nums font-semibold ${l.credit > 0 ? 'text-slate-900' : 'text-slate-300'}">${l.credit > 0 ? '฿' + fmtMoney(l.credit) : '-'}</td>
                  </tr>
                `
                  )
                  .join('')}
              </tbody>
              <tfoot>
                <tr class="bg-slate-50 font-bold border-t-2 border-slate-200">
                  <td colspan="3" class="text-right px-3 py-2">รวมทั้งสิ้น (สมดุล Dr = Cr)</td>
                  <td class="text-right px-3 py-2 tabular-nums">฿${fmtMoney(e.totalDebit)}</td>
                  <td class="text-right px-3 py-2 tabular-nums">฿${fmtMoney(e.totalCredit)}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          ${
            (e.attachments || []).length
              ? `<div class="space-y-1.5">
                   <div class="text-xs font-bold text-slate-600">ไฟล์แนบ / สลิป / ใบเสร็จ</div>
                   <div class="flex flex-wrap gap-2">
                     ${e.attachments
                       .map(
                         (a) => `<a href="/api/files/${escapeHtml(a.fileId)}" target="_blank" rel="noopener" class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-[#1D4ED8] hover:bg-blue-100"><i data-lucide="paperclip" class="w-3.5 h-3.5"></i> ${escapeHtml(a.fileName || 'ดูไฟล์แนบ')}</a>`
                       )
                       .join('')}
                   </div>
                 </div>`
              : ''
          }
        </div>
      `,
      footerHtml: `
        <div class="flex flex-wrap items-center justify-between gap-2 w-full">
          <div>
            ${
              !isVoided && !isReversal
                ? `<button type="button" id="jv-void-btn" class="btn-secondary text-rose-600 hover:bg-rose-50">กลับรายการ / ยกเลิก (VOID)</button>`
                : ''
            }
          </div>
          <div class="flex gap-2">
            <button type="button" id="jv-print-btn" class="btn-secondary"><i data-lucide="printer" class="w-4 h-4"></i> พิมพ์ JV (A4)</button>
            <button type="button" data-close-modal class="btn-primary">ปิด</button>
          </div>
        </div>
      `,
      onMount(overlay, close) {
        overlay.querySelector('#jv-print-btn').onclick = () => openPrintWindow('JOURNAL_ENTRY', e._id);
        overlay.querySelector('#jv-jump-rev')?.addEventListener('click', () => {
          close();
          openJournalEntryModal(e.reversedByEntryId._id, { onChanged });
        });
        overlay.querySelector('#jv-jump-orig')?.addEventListener('click', () => {
          close();
          openJournalEntryModal(e.reversesEntryId._id, { onChanged });
        });
        overlay.querySelector('#jv-void-btn')?.addEventListener('click', () => {
          close();
          openVoidJvModal(e._id, e.entryNo, onChanged);
        });
      },
    });
  } catch (err) {
    toast(err.message, 'error');
  }
}

function openVoidJvModal(id, entryNo, onChanged) {
  openModal({
    title: `กลับรายการ / ยกเลิก (VOID) — ${entryNo}`,
    subtitle: 'ระบบจะไม่ลบรายการทิ้ง แต่จะสร้างใบสำคัญกลับรายการ (Reversing Entry) เพื่อหักล้างยอดอัตโนมัติ',
    size: 'sm',
    bodyHtml: `
      <form id="jv-void-form" class="space-y-3 text-sm">
        <div class="flex flex-wrap gap-1.5">
          ${QUICK_VOID_REASONS.map(
            (rs) => `<button type="button" data-jvr="${escapeHtml(rs)}" class="px-2 py-1 rounded-lg text-[11px] bg-slate-100 hover:bg-slate-200 text-slate-700">${escapeHtml(rs)}</button>`
          ).join('')}
        </div>
        <div>
          <label class="form-label">เหตุผลการกลับรายการ (VOID) *</label>
          <textarea id="jv-void-reason" rows="3" required class="input-field" placeholder="ระบุเหตุผล..."></textarea>
        </div>
      </form>
    `,
    footerHtml: `
      <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
      <button type="submit" form="jv-void-form" id="jv-void-submit" class="btn-rose">ยืนยันกลับรายการ</button>
    `,
    onMount(overlay, close) {
      const ta = overlay.querySelector('#jv-void-reason');
      overlay.querySelectorAll('[data-jvr]').forEach((b) => {
        b.onclick = () => {
          ta.value = b.dataset.jvr;
          ta.focus();
        };
      });
      overlay.querySelector('#jv-void-form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const btn = overlay.querySelector('#jv-void-submit');
        btn.disabled = true;
        try {
          const r = await api.put(`/api/ledger/entries/${id}/void`, { reason: ta.value });
          toast(r.message, 'warning');
          close();
          if (typeof onChanged === 'function') onChanged();
        } catch (err) {
          toast(err.message, 'error');
          btn.disabled = false;
        }
      });
    },
  });
}

export async function openGeneralLedgerModal(code, { onChanged = null } = {}) {
  const today = getTodayTh();
  let dateFrom = `${getCurrentMonthTh()}-01`;
  let dateTo = today;

  const { overlay } = openModal({
    title: `บัญชีแยกประเภท (GL) — ${code}`,
    subtitle: 'คลิกเลขที่ใบสำคัญรายวันเพื่อดูรายการเต็ม',
    size: 'xl',
    bodyHtml: `
      <div class="space-y-3 text-sm">
        <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <span>ตั้งแต่</span>
            <input type="date" id="gl-from" value="${dateFrom}" class="input-field w-36 text-xs" />
            <span>ถึง</span>
            <input type="date" id="gl-to" value="${dateTo}" class="input-field w-36 text-xs" />
            <button type="button" id="gl-all" class="btn-secondary btn-sm">ทั้งหมดตั้งแต่ต้น</button>
          </div>
          <div id="gl-summary-pills" class="flex flex-wrap gap-3 text-xs tabular-nums"></div>
        </div>
        <div id="gl-table-box"></div>
      </div>
    `,
    footerHtml: `<button type="button" data-close-modal class="btn-primary">ปิด</button>`,
  });

  async function loadGl() {
    const box = overlay.querySelector('#gl-table-box');
    box.innerHTML = loadingState('กำลังโหลดบัญชีแยกประเภท...');
    try {
      const res = await api.get(`/api/ledger/accounts/${encodeURIComponent(code)}/gl`, { dateFrom, dateTo });
      const d = res.data;
      const pills = overlay.querySelector('#gl-summary-pills');
      pills.innerHTML = `
        <span>ยอดยกมา: <strong>฿${fmtMoney(d.openingBalance)}</strong></span>
        <span>Dr ช่วงนี้: <strong class="text-slate-900">฿${fmtMoney(d.periodDebit)}</strong></span>
        <span>Cr ช่วงนี้: <strong class="text-slate-900">฿${fmtMoney(d.periodCredit)}</strong></span>
        <span>คงเหลือปลายงวด: <strong class="text-[#1D4ED8] text-sm">฿${fmtMoney(d.closingBalance)}</strong></span>
      `;
      box.innerHTML = `
        <div class="rounded-xl border border-slate-200 overflow-hidden">
          <div class="px-3.5 py-2 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
            ${escapeHtml(d.account.code)} — ${escapeHtml(d.account.name)} (ฝั่งปกติ: ${d.account.normalBalance === 'DEBIT' ? 'เดบิต' : 'เครดิต'})
          </div>
          <div class="overflow-x-auto">
            <table class="data-table text-xs">
              <thead>
                <tr>
                  <th>วันที่</th>
                  <th>เลขที่ JV</th>
                  <th>ประเภท / อ้างอิง</th>
                  <th>รายการ</th>
                  <th class="text-right">เดบิต (Dr.)</th>
                  <th class="text-right">เครดิต (Cr.)</th>
                  <th class="text-right">คงเหลือสะสม</th>
                </tr>
              </thead>
              <tbody>
                <tr class="bg-slate-50/70 italic text-slate-500">
                  <td colspan="6" class="text-right">ยอดยกมา${dateFrom ? ` (ก่อน ${fmtDate(dateFrom)})` : ''}</td>
                  <td class="text-right tabular-nums font-semibold">฿${fmtMoney(d.openingBalance)}</td>
                </tr>
                ${
                  (d.rows || []).length
                    ? d.rows
                        .map(
                          (r) => `
                  <tr class="${r.status === 'VOIDED' ? 'opacity-60 bg-rose-50/30 line-through' : r.entryType === 'REVERSAL' ? 'bg-amber-50/40' : ''}">
                    <td class="tabular-nums whitespace-nowrap">${fmtDate(r.entryDate)}</td>
                    <td class="whitespace-nowrap">
                      <button type="button" data-gl-jv="${r.entryId}" class="font-semibold text-[#1D4ED8] hover:underline tabular-nums no-underline">${escapeHtml(r.entryNo)}</button>
                    </td>
                    <td class="text-slate-500">${escapeHtml(ENTRY_TYPE_LABELS[r.entryType] || r.entryType)}${r.refDocNo ? ' • ' + escapeHtml(r.refDocNo) : ''}</td>
                    <td>${escapeHtml(r.description)}</td>
                    <td class="text-right tabular-nums">${r.debit > 0 ? '฿' + fmtMoney(r.debit) : '-'}</td>
                    <td class="text-right tabular-nums">${r.credit > 0 ? '฿' + fmtMoney(r.credit) : '-'}</td>
                    <td class="text-right tabular-nums font-bold">฿${fmtMoney(r.runningBalance)}</td>
                  </tr>
                `
                        )
                        .join('')
                    : '<tr><td colspan="7" class="text-center py-8 text-slate-400">ไม่มีรายการเคลื่อนไหวในช่วงวันที่เลือก</td></tr>'
                }
              </tbody>
            </table>
          </div>
        </div>
      `;
      box.querySelectorAll('[data-gl-jv]').forEach((b) => {
        b.onclick = () => openJournalEntryModal(b.dataset.glJv, {
          onChanged: () => {
            loadGl();
            if (typeof onChanged === 'function') onChanged();
          },
        });
      });
    } catch (err) {
      box.innerHTML = `<div class="p-6 text-center text-rose-600 text-xs">${escapeHtml(err.message)}</div>`;
    }
  }

  overlay.querySelector('#gl-from').onchange = (e) => {
    dateFrom = e.target.value;
    loadGl();
  };
  overlay.querySelector('#gl-to').onchange = (e) => {
    dateTo = e.target.value;
    loadGl();
  };
  overlay.querySelector('#gl-all').onclick = () => {
    dateFrom = '';
    dateTo = '';
    overlay.querySelector('#gl-from').value = '';
    overlay.querySelector('#gl-to').value = '';
    loadGl();
  };
  loadGl();
}

export async function renderAccountingCoa(container, { onChanged = null } = {}) {
  let subTab = 'coa'; // 'coa' | 'entries'
  let coaFilter = { category: '', search: '', includeInactive: '0' };
  let jvFilter = {
    search: '',
    entryType: '',
    accountCode: '',
    paymentChannel: '',
    status: '',
    dateFrom: '',
    dateTo: '',
    page: 1,
    limit: 30,
  };
  let accountsCache = [];
  let refCache = null;
  let seq = 0;

  async function ensureRefs() {
    if (refCache) return refCache;
    const [dealsRes, fcRes] = await Promise.all([
      api.get('/api/sales', { limit: 150 }).catch(() => ({ data: [] })),
      api.get('/api/finance-companies').catch(() => ({ data: [] })),
    ]);
    refCache = {
      deals: (dealsRes.data || []).filter((d) => d.status !== 'CANCELLED'),
      financeCompanies: fcRes.data || [],
    };
    return refCache;
  }

  async function ensureAccounts() {
    if (accountsCache.length) return accountsCache;
    const res = await api.get('/api/ledger/accounts', { includeInactive: '1' });
    accountsCache = res.data || [];
    return accountsCache;
  }

  function notifyAndReload() {
    accountsCache = [];
    load();
    if (typeof onChanged === 'function') onChanged();
  }

  function renderShell() {
    container.innerHTML = `
      <div class="space-y-4">
        <div class="card p-3.5 flex flex-wrap items-center justify-between gap-2.5">
          <div class="inline-flex rounded-xl bg-slate-100 p-1 gap-1">
            <button type="button" data-coa-sub="coa" class="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
              subTab === 'coa' ? 'bg-white text-[#1D4ED8] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }">ผังบัญชี 5 หมวด (COA)</button>
            <button type="button" data-coa-sub="entries" class="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
              subTab === 'entries' ? 'bg-white text-[#1D4ED8] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }">สมุดรายวันทั่วไป (JV)</button>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" id="coa-btn-expense" class="btn-rose btn-sm">+ บันทึกค่าใช้จ่าย</button>
            <button type="button" id="coa-btn-fincom" class="btn-emerald btn-sm">+ ค่าคอมไฟแนนซ์ (4201)</button>
            <button type="button" id="coa-btn-equity" class="btn-secondary btn-sm text-purple-700 border-purple-200 hover:bg-purple-50">+ เติมทุน / ถอนส่วนตัว</button>
            <button type="button" id="coa-btn-manual-jv" class="btn-secondary btn-sm">+ ลงรายวัน (JV)</button>
          </div>
        </div>
        <div id="coa-body"></div>
      </div>
    `;

    container.querySelectorAll('[data-coa-sub]').forEach((b) => {
      b.onclick = () => {
        subTab = b.dataset.coaSub;
        renderShell();
        load();
      };
    });
    container.querySelector('#coa-btn-expense').onclick = openExpenseModal;
    container.querySelector('#coa-btn-fincom').onclick = openFinanceCommissionModal;
    container.querySelector('#coa-btn-equity').onclick = openEquityModal;
    container.querySelector('#coa-btn-manual-jv').onclick = openManualJvModal;
    refreshIcons();
  }

  async function load() {
    const mySeq = ++seq;
    const body = container.querySelector('#coa-body');
    if (!body) return;
    const active = document.activeElement;
    const restoreId = active && body.contains(active) && active.id ? active.id : null;
    const restorePos = restoreId && typeof active.selectionStart === 'number' ? active.selectionStart : null;
    if (!restoreId) {
      body.innerHTML = `<div class="card">${loadingState('กำลังโหลดข้อมูลผังบัญชีและสมุดรายวัน...')}</div>`;
    }
    try {
      if (subTab === 'coa') await loadCoaView(mySeq, body);
      else await loadEntriesView(mySeq, body);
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

  async function loadCoaView(mySeq, body) {
    const res = await api.get('/api/ledger/accounts', coaFilter);
    if (mySeq !== seq || subTab !== 'coa') return;
    const rows = res.data || [];
    if (!coaFilter.category && !coaFilter.search) accountsCache = rows;
    const s = res.summary || {};

    const grouped = new Map();
    for (const cat of Object.keys(CATEGORY_META)) grouped.set(cat, []);
    for (const a of rows) {
      if (!grouped.has(a.category)) grouped.set(a.category, []);
      grouped.get(a.category).push(a);
    }

    body.innerHTML = `
      <div class="space-y-4">
        <div class="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div class="card p-3 border-l-4 border-l-emerald-500">
            <div class="text-slate-500 font-semibold">1. สินทรัพย์รวม</div>
            <div class="font-display text-lg font-bold text-slate-900 tabular-nums mt-0.5">฿${fmtMoney(s.asset)}</div>
          </div>
          <div class="card p-3 border-l-4 border-l-amber-500">
            <div class="text-slate-500 font-semibold">2. หนี้สินรวม</div>
            <div class="font-display text-lg font-bold text-slate-900 tabular-nums mt-0.5">฿${fmtMoney(s.liability)}</div>
          </div>
          <div class="card p-3 border-l-4 border-l-purple-500">
            <div class="text-slate-500 font-semibold">3. ทุนสุทธิ (รวมกำไรสะสม)</div>
            <div class="font-display text-lg font-bold text-slate-900 tabular-nums mt-0.5">฿${fmtMoney(s.equityNet)}</div>
            <div class="text-[11px] text-slate-400 tabular-nums">ถอนส่วนตัว ฿${fmtMoney(s.ownerDrawing)}</div>
          </div>
          <div class="card p-3 border-l-4 border-l-[#1D4ED8]">
            <div class="text-slate-500 font-semibold">4. รายได้สะสมทั้งหมด</div>
            <div class="font-display text-lg font-bold text-[#1D4ED8] tabular-nums mt-0.5">฿${fmtMoney(s.revenue)}</div>
          </div>
          <div class="card p-3 border-l-4 border-l-rose-500 col-span-2 lg:col-span-1">
            <div class="text-slate-500 font-semibold">5. ค่าใช้จ่ายสะสมทั้งหมด</div>
            <div class="font-display text-lg font-bold text-rose-700 tabular-nums mt-0.5">฿${fmtMoney(s.expense)}</div>
            <div class="text-[11px] font-semibold ${(s.netProfit || 0) >= 0 ? 'text-emerald-700' : 'text-rose-600'} tabular-nums">กำไรสะสม ฿${fmtMoney(s.netProfit)}</div>
          </div>
        </div>

        <div class="card p-3 flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <input id="coa-search" type="search" value="${escapeHtml(coaFilter.search)}" placeholder="ค้นหารหัส หรือชื่อบัญชี..." class="input-field w-60" />
            <select id="coa-cat" class="input-field w-48">
              <option value="">ทุกหมวดบัญชี (5 หมวด)</option>
              ${Object.entries(CATEGORY_META)
                .map(([k, m]) => `<option value="${k}" ${coaFilter.category === k ? 'selected' : ''}>${escapeHtml(m.label)}</option>`)
                .join('')}
            </select>
            <label class="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
              <input type="checkbox" id="coa-inc-inactive" ${coaFilter.includeInactive === '1' ? 'checked' : ''} /> แสดงบัญชีที่ปิดใช้งาน
            </label>
          </div>
          <button type="button" id="coa-add-acc" class="btn-primary btn-sm">+ เพิ่มบัญชีย่อย</button>
        </div>

        ${Array.from(grouped.entries())
          .filter(([, list]) => list.length > 0)
          .map(([cat, list]) => {
            const meta = CATEGORY_META[cat];
            const catSum = list.reduce((sum, a) => {
              if (cat === 'EQUITY' && a.normalBalance === 'DEBIT') return sum - a.balance;
              return sum + a.balance;
            }, 0);
            return `
            <div class="card overflow-hidden">
              <div class="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between border-l-4 ${meta.border}">
                <span class="font-display font-semibold text-sm text-slate-900">${escapeHtml(meta.label)} (${list.length})</span>
                <span class="text-xs font-bold tabular-nums text-slate-700">รวมหมวด ฿${fmtMoney(catSum)}</span>
              </div>
              <div class="overflow-x-auto">
                <table class="data-table text-xs">
                  <thead>
                    <tr>
                      <th class="w-24">รหัส</th>
                      <th>ชื่อบัญชี / คำอธิบาย</th>
                      <th class="w-20 text-center">ฝั่งปกติ</th>
                      <th class="text-right w-28">เดบิตสะสม</th>
                      <th class="text-right w-28">เครดิตสะสม</th>
                      <th class="text-right w-32">ยอดคงเหลือ</th>
                      <th class="text-right w-28">จัดการ</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${list
                      .map(
                        (a) => `
                      <tr class="${a.isActive === false ? 'opacity-50 bg-slate-50' : ''}">
                        <td>
                          <button type="button" data-open-gl="${escapeHtml(a.code)}" class="font-bold text-[#1D4ED8] hover:underline tabular-nums">${escapeHtml(a.code)}</button>
                        </td>
                        <td>
                          <div class="font-semibold text-slate-900">
                            ${escapeHtml(a.name)}
                            ${a.isSystemAccount ? '<span class="ml-1 px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px]">หลัก</span>' : '<span class="ml-1 px-1.5 py-0.5 rounded bg-blue-50 text-[#1D4ED8] text-[10px]">ย่อย</span>'}
                            ${a.isActive === false ? '<span class="ml-1 text-rose-600 text-[10px] font-bold">ปิดใช้งาน</span>' : ''}
                          </div>
                          ${a.description ? `<div class="text-[11px] text-slate-500">${escapeHtml(a.description)}</div>` : ''}
                        </td>
                        <td class="text-center">
                          <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold ${a.normalBalance === 'DEBIT' ? 'bg-emerald-50 text-emerald-700' : 'bg-sky-50 text-sky-700'}">${a.normalBalance === 'DEBIT' ? 'Dr.' : 'Cr.'}</span>
                        </td>
                        <td class="text-right tabular-nums text-slate-500">฿${fmtMoney(a.totalDebit)}</td>
                        <td class="text-right tabular-nums text-slate-500">฿${fmtMoney(a.totalCredit)}</td>
                        <td class="text-right tabular-nums font-bold ${a.balance < 0 ? 'text-rose-600' : 'text-slate-900'}">฿${fmtMoney(a.balance)}</td>
                        <td class="text-right whitespace-nowrap space-x-1">
                          <button type="button" data-open-gl="${escapeHtml(a.code)}" class="btn-secondary btn-sm" title="ดูบัญชีแยกประเภท (GL)">GL</button>
                          ${
                            !a.isSystemAccount
                              ? `<button type="button" data-del-acc="${a._id}" data-acc-label="${escapeHtml(a.code + ' ' + a.name)}" class="btn-secondary btn-sm text-rose-600 hover:bg-rose-50" title="ลบบัญชีย่อย"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>`
                              : ''
                          }
                        </td>
                      </tr>
                    `
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>
            </div>
          `;
          })
          .join('')}
        ${!rows.length ? '<div class="card p-10 text-center text-slate-400 text-sm">ไม่พบบัญชีตามเงื่อนไขที่ค้นหา</div>' : ''}
      </div>
    `;

    bindLiveSearch(body.querySelector('#coa-search'), (val) => {
      coaFilter.search = val;
      load();
    });
    body.querySelector('#coa-cat').onchange = (e) => {
      coaFilter.category = e.target.value;
      load();
    };
    body.querySelector('#coa-inc-inactive').onchange = (e) => {
      coaFilter.includeInactive = e.target.checked ? '1' : '0';
      load();
    };
    body.querySelector('#coa-add-acc').onclick = openAddAccountModal;
    body.querySelectorAll('[data-open-gl]').forEach((b) => {
      b.onclick = () => openGeneralLedgerModal(b.dataset.openGl, { onChanged: notifyAndReload });
    });
    body.querySelectorAll('[data-del-acc]').forEach((b) => {
      b.onclick = async () => {
        const ok = await confirmDialog({
          title: 'ลบบัญชีย่อย',
          message: `ต้องการลบบัญชี "${b.dataset.accLabel}" ใช่หรือไม่? (ลบได้เฉพาะบัญชีที่ยังไม่เคยถูกใช้ลงรายวัน)`,
          confirmText: 'ลบบัญชี',
          tone: 'rose',
        });
        if (!ok) return;
        try {
          const r = await api.delete(`/api/ledger/accounts/${b.dataset.delAcc}`);
          toast(r.message);
          notifyAndReload();
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    });
  }

  async function loadEntriesView(mySeq, body) {
    const [res, allAccs] = await Promise.all([
      api.get('/api/ledger/entries', jvFilter),
      ensureAccounts(),
    ]);
    if (mySeq !== seq || subTab !== 'entries') return;
    const rows = res.data || [];
    const total = Number(res.total || rows.length);
    const s = res.summary || {};

    body.innerHTML = `
      <div class="space-y-3">
        <div class="card p-3 flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <input id="jv-search" type="search" value="${escapeHtml(jvFilter.search)}" placeholder="ค้นหาเลข JV, คำอธิบาย, อ้างอิง, รหัสบัญชี..." class="input-field w-64" />
            <select id="jv-type" class="input-field w-44">
              <option value="">ทุกประเภทรายการ</option>
              ${Object.entries(ENTRY_TYPE_LABELS)
                .map(([k, lbl]) => `<option value="${k}" ${jvFilter.entryType === k ? 'selected' : ''}>${escapeHtml(lbl)}</option>`)
                .join('')}
            </select>
            <select id="jv-acc" class="input-field w-48">
              <option value="">ทุกรหัสบัญชี</option>
              ${allAccs
                .map((a) => `<option value="${a.code}" ${jvFilter.accountCode === a.code ? 'selected' : ''}>${escapeHtml(a.code)} - ${escapeHtml(a.name)}</option>`)
                .join('')}
            </select>
            <select id="jv-ch" class="input-field w-32">
              <option value="">ทุกช่องทาง</option>
              <option value="CASH" ${jvFilter.paymentChannel === 'CASH' ? 'selected' : ''}>เงินสด</option>
              <option value="BANK_TRANSFER" ${jvFilter.paymentChannel === 'BANK_TRANSFER' ? 'selected' : ''}>โอนธนาคาร</option>
              <option value="FINANCE" ${jvFilter.paymentChannel === 'FINANCE' ? 'selected' : ''}>ไฟแนนซ์</option>
            </select>
            <select id="jv-status" class="input-field w-32">
              <option value="">ทุกสถานะ</option>
              <option value="POSTED" ${jvFilter.status === 'POSTED' ? 'selected' : ''}>POSTED</option>
              <option value="VOIDED" ${jvFilter.status === 'VOIDED' ? 'selected' : ''}>VOIDED</option>
            </select>
            <input id="jv-from" type="date" value="${escapeHtml(jvFilter.dateFrom)}" class="input-field w-36 text-xs" />
            <input id="jv-to" type="date" value="${escapeHtml(jvFilter.dateTo)}" class="input-field w-36 text-xs" />
          </div>
          <div class="text-xs text-slate-500 tabular-nums">
            ทั้งหมด <strong>${fmtInt(total)}</strong> รายการ • ยอด Dr=Cr <strong>฿${fmtMoney(s.sumDebit)}</strong>
          </div>
        </div>

        <div class="card overflow-hidden">
          <div class="overflow-x-auto">
            <table class="data-table text-xs">
              <thead>
                <tr>
                  <th>เลขที่ JV / วันที่</th>
                  <th>ประเภท / ช่องทาง</th>
                  <th>คำอธิบาย / คู่ค้า</th>
                  <th>คู่บัญชี (เดบิต / เครดิต)</th>
                  <th class="text-right">ยอดเงิน (Dr=Cr)</th>
                  <th>สถานะ</th>
                  <th class="text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                ${
                  rows.length
                    ? rows
                        .map(
                          (e) => `
                  <tr class="${e.status === 'VOIDED' ? 'opacity-60 bg-rose-50/30' : e.entryType === 'REVERSAL' ? 'bg-amber-50/30' : ''}">
                    <td class="whitespace-nowrap">
                      <button type="button" data-open-jv="${e._id}" class="font-bold text-[#1D4ED8] hover:underline tabular-nums">${escapeHtml(e.entryNo)}</button>
                      <div class="text-[11px] text-slate-500">${fmtDate(e.entryDate, true)}</div>
                      ${e.refDocNo ? `<div class="text-[10px] text-slate-400 tabular-nums">อ้างอิง: ${escapeHtml(e.refDocNo)}</div>` : ''}
                    </td>
                    <td class="whitespace-nowrap">
                      <div class="font-semibold text-slate-800">${escapeHtml(ENTRY_TYPE_LABELS[e.entryType] || e.entryType)}</div>
                      <div class="text-[11px] text-slate-500">${escapeHtml(CHANNEL_LABELS[e.paymentChannel] || '-')}</div>
                    </td>
                    <td>
                      <div class="font-medium text-slate-900 max-w-xs">${escapeHtml(e.description)}</div>
                      ${e.partyName ? `<div class="text-[11px] text-slate-500">${escapeHtml(e.partyName)}</div>` : ''}
                    </td>
                    <td class="space-y-0.5 tabular-nums text-[11px]">
                      ${(e.lines || [])
                        .slice(0, 4)
                        .map(
                          (l) => `
                        <div class="${l.credit > 0 ? 'pl-3 text-slate-500' : 'text-slate-800 font-medium'}">
                          ${l.debit > 0 ? 'Dr.' : 'Cr.'} ${escapeHtml(l.accountCode)} ${escapeHtml(l.accountName)}
                          <span class="ml-1 font-semibold">฿${fmtMoney(l.debit || l.credit)}</span>
                        </div>
                      `
                        )
                        .join('')}
                      ${(e.lines || []).length > 4 ? `<div class="text-slate-400">+ อีก ${e.lines.length - 4} บรรทัด...</div>` : ''}
                    </td>
                    <td class="text-right tabular-nums font-bold text-slate-900 whitespace-nowrap">฿${fmtMoney(e.totalDebit)}</td>
                    <td>
                      <span class="inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        e.status === 'VOIDED'
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : e.entryType === 'REVERSAL'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }">${e.status === 'VOIDED' ? 'VOIDED' : e.entryType === 'REVERSAL' ? 'REVERSAL' : 'POSTED'}</span>
                    </td>
                    <td class="text-right whitespace-nowrap space-x-1">
                      <button type="button" data-open-jv="${e._id}" class="btn-secondary btn-sm" title="ดูรายละเอียด"><i data-lucide="eye" class="w-3.5 h-3.5"></i></button>
                      <button type="button" data-print-jv="${e._id}" class="btn-secondary btn-sm" title="พิมพ์ A4"><i data-lucide="printer" class="w-3.5 h-3.5"></i></button>
                      ${
                        e.status === 'POSTED' && e.entryType !== 'REVERSAL'
                          ? `<button type="button" data-void-jv="${e._id}" data-jvno="${escapeHtml(e.entryNo)}" class="btn-secondary btn-sm text-rose-600 hover:bg-rose-50">VOID</button>`
                          : ''
                      }
                    </td>
                  </tr>
                `
                        )
                        .join('')
                    : '<tr><td colspan="7" class="text-center py-10 text-slate-400">ยังไม่มีรายการในสมุดรายวันตามเงื่อนไขที่เลือก</td></tr>'
                }
              </tbody>
            </table>
          </div>
          ${renderPagination({ page: jvFilter.page, limit: jvFilter.limit, total })}
        </div>
      </div>
    `;

    bindLiveSearch(body.querySelector('#jv-search'), (val) => {
      jvFilter.search = val;
      jvFilter.page = 1;
      load();
    });
    const bindSel = (id, key) => {
      body.querySelector(`#${id}`)?.addEventListener('change', (e) => {
        jvFilter[key] = e.target.value;
        jvFilter.page = 1;
        load();
      });
    };
    bindSel('jv-type', 'entryType');
    bindSel('jv-acc', 'accountCode');
    bindSel('jv-ch', 'paymentChannel');
    bindSel('jv-status', 'status');
    bindSel('jv-from', 'dateFrom');
    bindSel('jv-to', 'dateTo');

    body.querySelectorAll('[data-page]').forEach((b) => {
      b.onclick = () => {
        if (!b.disabled) {
          jvFilter.page = Number(b.dataset.page);
          load();
        }
      };
    });
    body.querySelectorAll('[data-open-jv]').forEach((b) => {
      b.onclick = () => openJournalEntryModal(b.dataset.openJv, { onChanged: notifyAndReload });
    });
    body.querySelectorAll('[data-print-jv]').forEach((b) => {
      b.onclick = () => openPrintWindow('JOURNAL_ENTRY', b.dataset.printJv);
    });
    body.querySelectorAll('[data-void-jv]').forEach((b) => {
      b.onclick = () => openVoidJvModal(b.dataset.voidJv, b.dataset.jvno, notifyAndReload);
    });
  }

  function openAddAccountModal() {
    openModal({
      title: 'เพิ่มบัญชีย่อยใหม่ภายใต้ผังบัญชี 5 หมวด',
      size: 'sm',
      bodyHtml: `
        <form id="add-acc-form" class="space-y-3 text-sm">
          <div class="grid grid-cols-2 gap-3">
            <div><label class="form-label">รหัสบัญชี *</label><input name="code" required placeholder="เช่น 5307 หรือ 1102-1" class="input-field tabular-nums uppercase" /></div>
            <div>
              <label class="form-label">หมวดหลัก *</label>
              <select name="category" id="aa-cat" class="input-field">
                ${Object.entries(CATEGORY_META).map(([k, m]) => `<option value="${k}">${escapeHtml(m.short)}</option>`).join('')}
              </select>
            </div>
          </div>
          <div>
            <label class="form-label">หมวดหมู่ย่อย *</label>
            <select name="subCategory" id="aa-sub" class="input-field"></select>
          </div>
          <div><label class="form-label">ชื่อบัญชี *</label><input name="name" required placeholder="เช่น เงินฝากธนาคารกสิกรไทย" class="input-field" /></div>
          <div><label class="form-label">คำอธิบาย</label><input name="description" class="input-field" placeholder="หมายเหตุการใช้งาน (ถ้ามี)" /></div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="add-acc-form" id="aa-submit" class="btn-primary">เพิ่มบัญชี</button>
      `,
      onMount(overlay, close) {
        const catSel = overlay.querySelector('#aa-cat');
        const subSel = overlay.querySelector('#aa-sub');
        const syncSub = () => {
          const list = SUBCAT_BY_CATEGORY[catSel.value] || [];
          subSel.innerHTML = list.map(([v, l]) => `<option value="${v}">${escapeHtml(l)}</option>`).join('');
        };
        catSel.onchange = syncSub;
        syncSub();

        overlay.querySelector('#add-acc-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = overlay.querySelector('#aa-submit');
          btn.disabled = true;
          try {
            const fd = new FormData(e.target);
            const r = await api.post('/api/ledger/accounts', Object.fromEntries(fd));
            toast(r.message);
            close();
            notifyAndReload();
          } catch (err) {
            toast(err.message, 'error');
            btn.disabled = false;
          }
        });
      },
    });
  }

  async function openExpenseModal() {
    const [allAccs, refs] = await Promise.all([ensureAccounts(), ensureRefs()]);
    const expAccs = allAccs.filter((a) => a.category === 'EXPENSE' && a.isActive !== false);
    const dealOpts = refs.deals.map((d) => ({
      value: d._id,
      label: `${d.docNo} — ${d.customerId?.fullName || '-'}`,
      sublabel: `${d.vehicleId?.brand || ''} ${d.vehicleId?.modelSnapshot?.modelName || ''} (${d.vehicleId?.vin || ''})`,
    }));

    openModal({
      title: 'บันทึกค่าใช้จ่ายดำเนินงาน (ขาย & บริหาร)',
      subtitle: 'ระบบจะลงสมุดรายวันอัตโนมัติ (Dr. ค่าใช้จ่าย + ภาษีซื้อ / Cr. เงินสด-ธนาคาร + WHT)',
      size: 'lg',
      bodyHtml: `
        <form id="exp-form" class="space-y-3 text-sm">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 overflow-visible">
            <div>
              <label class="form-label">หมวดค่าใช้จ่าย (หมวด 5) *</label>
              ${renderSearchableSelect({ id: 'exp-acc-picker', name: 'expenseAccountCode', placeholder: 'พิมพ์ค้นหา เช่น ค่าเช่า, ค่าไฟ, ยิงแอด, เงินเดือน...' })}
            </div>
            <div>
              <label class="form-label">ช่องทางจ่ายเงิน *</label>
              <select name="paymentAccountCode" id="exp-pay-code" class="input-field">
                <option value="1102">1102 — เงินฝากธนาคาร (โอนจ่าย)</option>
                <option value="1101">1101 — เงินสด</option>
                <option value="2102">2102 — ตั้งค้างจ่ายคู่ค้าอื่น (AP)</option>
              </select>
            </div>
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label class="form-label">จำนวนเงิน (บาท) *</label>
              <input type="number" name="amount" id="exp-amt" min="0.01" step="0.01" required placeholder="0.00" class="input-field tabular-nums font-bold" />
            </div>
            <div>
              <label class="form-label">ภาษีมูลค่าเพิ่ม (VAT 7%)</label>
              <select name="vatMode" id="exp-vat" class="input-field">
                <option value="NO_VAT">ไม่มี VAT</option>
                <option value="INCLUSIVE">รวม VAT 7% (มีใบกำกับซื้อ)</option>
                <option value="EXCLUSIVE">แยก VAT 7% เพิ่ม</option>
              </select>
            </div>
            <div>
              <label class="form-label">หัก ณ ที่จ่าย (WHT)</label>
              <select name="whtRate" id="exp-wht" class="input-field">
                <option value="0">ไม่หัก ณ ที่จ่าย</option>
                <option value="1">หัก 1% (ค่าขนส่ง/ประกัน)</option>
                <option value="2">หัก 2% (ค่าโฆษณา)</option>
                <option value="3">หัก 3% (ค่าบริการ/จ้างทำของ/นายหน้า)</option>
                <option value="5">หัก 5% (ค่าเช่า)</option>
              </select>
            </div>
          </div>
          <div id="exp-preview" class="p-3 rounded-xl bg-rose-50/50 border border-rose-200 text-xs tabular-nums"></div>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div><label class="form-label">วันที่จ่าย *</label><input type="date" name="entryDate" value="${getTodayTh()}" required class="input-field" /></div>
            <div><label class="form-label">จ่ายให้แก่ (ผู้รับเงิน/ร้านค้า)</label><input name="partyName" class="input-field" placeholder="เช่น การไฟฟ้า, Meta Ads" /></div>
            <div><label class="form-label">เลขที่บิล / อ้างอิง</label><input name="refDocNo" class="input-field tabular-nums" /></div>
          </div>
          <div><label class="form-label">รายละเอียดค่าใช้จ่าย *</label><input name="description" required class="input-field" placeholder="เช่น ค่ายิงแอด Facebook เดือน ธ.ค. 2569" /></div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 overflow-visible">
            <div>
              <label class="form-label">ผูกใบขายรถ (ถ้าเป็นค่านายหน้า/ของแถม)</label>
              ${renderSearchableSelect({ id: 'exp-deal-picker', name: 'salesDealId', placeholder: 'ไม่บังคับ — ค้นหาเลขใบขาย/ลูกค้า...' })}
            </div>
            <div>
              <label class="form-label">สลิป/ใบเสร็จค่าใช้จ่าย</label>
              <input type="file" id="exp-slip" accept="image/*,application/pdf" multiple class="input-field text-xs py-1.5" />
            </div>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="exp-form" id="exp-submit" class="btn-rose">บันทึกค่าใช้จ่าย</button>
      `,
      onMount(overlay, close) {
        const expCtrl = bindSearchableSelect(overlay.querySelector('#exp-acc-picker'), {
          options: expAccs.map((a) => ({
            value: a.code,
            label: `${a.code} — ${a.name}`,
            badge: a.subCategory === 'SELLING_EXPENSE' ? 'ขาย' : a.subCategory === 'ADMIN_EXPENSE' ? 'บริหาร' : 'COGS',
          })),
          value: '',
        });
        const dealCtrl = bindSearchableSelect(overlay.querySelector('#exp-deal-picker'), {
          options: dealOpts,
          value: '',
        });

        const amtInp = overlay.querySelector('#exp-amt');
        const vatSel = overlay.querySelector('#exp-vat');
        const whtSel = overlay.querySelector('#exp-wht');
        const prev = overlay.querySelector('#exp-preview');
        const updatePrev = () => {
          const v = calcVatLocal(amtInp.value, vatSel.value);
          const wht = round2(v.subtotal * (Number(whtSel.value || 0) / 100));
          const net = round2(v.grandTotal - wht);
          prev.innerHTML = `
            <div class="flex flex-wrap justify-between gap-2">
              <span>ค่าใช้จ่ายก่อน VAT: <strong>฿${fmtMoney(v.subtotal)}</strong></span>
              <span>ภาษีซื้อ (1401): <strong>฿${fmtMoney(v.vatAmount)}</strong></span>
              <span>หัก ณ ที่จ่าย (2302): <strong class="text-amber-800">-฿${fmtMoney(wht)}</strong></span>
              <span class="text-sm font-bold text-rose-700">ยอดจ่ายสุทธิ: ฿${fmtMoney(net)}</span>
            </div>
          `;
        };
        amtInp.oninput = updatePrev;
        vatSel.onchange = updatePrev;
        whtSel.onchange = updatePrev;
        updatePrev();

        overlay.querySelector('#exp-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const code = expCtrl?.getValue();
          if (!code) {
            toast('กรุณาเลือกหมวดค่าใช้จ่าย (หมวด 5)', 'warning');
            return;
          }
          const btn = overlay.querySelector('#exp-submit');
          btn.disabled = true;
          try {
            const attachments = await uploadJvAttachment(overlay.querySelector('#exp-slip'), 'สลิป-ใบเสร็จค่าใช้จ่าย');
            const fd = new FormData(e.target);
            const r = await api.post('/api/ledger/expenses', {
              expenseAccountCode: code,
              paymentAccountCode: fd.get('paymentAccountCode'),
              amount: Number(fd.get('amount')),
              vatMode: fd.get('vatMode'),
              whtRate: Number(fd.get('whtRate') || 0),
              entryDate: fd.get('entryDate'),
              partyName: fd.get('partyName'),
              refDocNo: fd.get('refDocNo'),
              description: fd.get('description'),
              salesDealId: dealCtrl?.getValue() || null,
              attachments,
            });
            toast(r.message);
            close();
            notifyAndReload();
          } catch (err) {
            toast(err.message, 'error');
            btn.disabled = false;
          }
        });
      },
    });
  }

  async function openFinanceCommissionModal() {
    const refs = await ensureRefs();
    const fcOpts = refs.financeCompanies.map((f) => ({ value: f._id, label: f.name, sublabel: f.taxId || '' }));
    const dealOpts = refs.deals
      .filter((d) => d.saleType === 'FINANCE')
      .map((d) => ({
        value: d._id,
        label: `${d.docNo} — ${d.customerId?.fullName || '-'}`,
        sublabel: `${d.vehicleId?.brand || ''} ${d.vehicleId?.modelSnapshot?.modelName || ''} (${d.financeInfo?.financeCompanyId?.name || ''})`,
      }));

    openModal({
      title: 'บันทึกรายได้ค่าคอมมิชชัน / ค่าจัดไฟแนนซ์ (4201)',
      subtitle: 'หากผูกเลขใบขาย ยอดค่าคอมจะถูกบวกเข้าในรายงานกำไรสุทธิรายคันอัตโนมัติ',
      size: 'md',
      bodyHtml: `
        <form id="fc-form" class="space-y-3 text-sm">
          <div class="overflow-visible">
            <label class="form-label">บริษัทไฟแนนซ์</label>
            ${renderSearchableSelect({ id: 'fc-comp-picker', name: 'financeCompanyId', placeholder: 'พิมพ์ค้นหาชื่อบริษัทไฟแนนซ์...' })}
          </div>
          <div class="overflow-visible">
            <label class="form-label">ผูกใบขายรถ (ไม่บังคับ — แต่แนะนำให้ผูกเพื่อคำนวณกำไรรายคัน)</label>
            ${renderSearchableSelect({ id: 'fc-deal-picker', name: 'salesDealId', placeholder: 'พิมพ์ค้นหาเลขใบขาย / ชื่อลูกค้า...' })}
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="form-label">จำนวนเงินค่าคอม (บาท) *</label><input type="number" name="amount" min="0.01" step="0.01" required placeholder="0.00" class="input-field tabular-nums font-bold" /></div>
            <div><label class="form-label">วันที่รับเงิน *</label><input type="date" name="entryDate" value="${getTodayTh()}" required class="input-field" /></div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="form-label">ช่องทางรับเงิน</label>
              <select name="paymentAccountCode" class="input-field">
                <option value="1102">1102 — เงินฝากธนาคาร</option>
                <option value="1101">1101 — เงินสด</option>
                <option value="1202">1202 — ตั้งค้างรับลูกหนี้ไฟแนนซ์</option>
              </select>
            </div>
            <div>
              <label class="form-label">โหมด VAT 7%</label>
              <select name="vatMode" class="input-field">
                <option value="NO_VAT">ไม่มี VAT</option>
                <option value="INCLUSIVE">รวม VAT 7%</option>
                <option value="EXCLUSIVE">แยก VAT 7% เพิ่ม</option>
              </select>
            </div>
          </div>
          <div><label class="form-label">รายละเอียด / หมายเหตุ</label><input name="description" class="input-field" placeholder="เช่น ค่าคอมมิชชันจัดไฟแนนซ์ประจำงวด" /></div>
          <div><label class="form-label">สลิปโอนค่าคอมไฟแนนซ์</label><input type="file" id="fc-slip" accept="image/*,application/pdf" class="input-field text-xs py-1.5" /></div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="fc-form" id="fc-submit" class="btn-emerald">บันทึกรายได้ค่าคอม</button>
      `,
      onMount(overlay, close) {
        const fcCtrl = bindSearchableSelect(overlay.querySelector('#fc-comp-picker'), { options: fcOpts, value: '' });
        const dealCtrl = bindSearchableSelect(overlay.querySelector('#fc-deal-picker'), { options: dealOpts, value: '' });

        overlay.querySelector('#fc-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = overlay.querySelector('#fc-submit');
          btn.disabled = true;
          try {
            const attachments = await uploadJvAttachment(overlay.querySelector('#fc-slip'), 'สลิปค่าคอมไฟแนนซ์');
            const fd = new FormData(e.target);
            const r = await api.post('/api/ledger/finance-commission', {
              financeCompanyId: fcCtrl?.getValue() || null,
              salesDealId: dealCtrl?.getValue() || null,
              amount: Number(fd.get('amount')),
              entryDate: fd.get('entryDate'),
              paymentAccountCode: fd.get('paymentAccountCode'),
              vatMode: fd.get('vatMode'),
              description: fd.get('description'),
              attachments,
            });
            toast(r.message);
            close();
            notifyAndReload();
          } catch (err) {
            toast(err.message, 'error');
            btn.disabled = false;
          }
        });
      },
    });
  }

  function openEquityModal() {
    let action = 'OWNER_DRAWING';
    openModal({
      title: 'บันทึกเงินทุนเจ้าของ & เงินถอนใช้ส่วนตัว',
      subtitle: 'แยกบัญชี 3101 (เติมทุน) และ 3201 (ถอนใช้ส่วนตัว) ออกจากงบกำไรขาดทุน',
      size: 'md',
      bodyHtml: `
        <form id="eq-form" class="space-y-3 text-sm">
          <div class="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100">
            <button type="button" data-eq-act="CAPITAL_IN" class="py-2 rounded-lg text-xs font-bold transition">เติมทุนเข้าร้าน (3101)</button>
            <button type="button" data-eq-act="OWNER_DRAWING" class="py-2 rounded-lg text-xs font-bold transition">ถอนใช้ส่วนตัว (3201)</button>
          </div>
          <div id="eq-hint" class="p-3 rounded-xl text-xs border"></div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="form-label">จำนวนเงิน (บาท) *</label><input type="number" name="amount" min="0.01" step="0.01" required placeholder="0.00" class="input-field tabular-nums font-bold" /></div>
            <div><label class="form-label">วันที่ทำรายการ *</label><input type="date" name="entryDate" value="${getTodayTh()}" required class="input-field" /></div>
          </div>
          <div>
            <label class="form-label">ช่องทางเงิน *</label>
            <select name="paymentAccountCode" class="input-field">
              <option value="1102">1102 — เงินฝากธนาคาร</option>
              <option value="1101">1101 — เงินสด</option>
            </select>
          </div>
          <div><label class="form-label">รายละเอียด *</label><input name="description" required class="input-field" placeholder="เช่น เติมทุนหมุนเวียน / ถอนใช้ส่วนตัวเจ้าของ" /></div>
          <div><label class="form-label">สลิปเติมทุน/ถอนส่วนตัว</label><input type="file" id="eq-slip" accept="image/*,application/pdf" class="input-field text-xs py-1.5" /></div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="eq-form" id="eq-submit" class="btn-primary">บันทึกรายการ</button>
      `,
      onMount(overlay, close) {
        const hint = overlay.querySelector('#eq-hint');
        const sync = () => {
          overlay.querySelectorAll('[data-eq-act]').forEach((b) => {
            const on = b.dataset.eqAct === action;
            b.className = `py-2 rounded-lg text-xs font-bold transition ${
              on
                ? action === 'CAPITAL_IN'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-purple-600 text-white shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`;
          });
          if (action === 'CAPITAL_IN') {
            hint.className = 'p-3 rounded-xl text-xs border border-emerald-200 bg-emerald-50 text-emerald-900';
            hint.innerHTML = '<strong>เติมทุนเข้าร้าน:</strong> Dr. เงินสด/ธนาคาร (1101/1102) / Cr. เงินทุนเจ้าของกิจการ (3101)';
          } else {
            hint.className = 'p-3 rounded-xl text-xs border border-purple-200 bg-purple-50 text-purple-900';
            hint.innerHTML = '<strong>ถอนเงินใช้ส่วนตัว:</strong> Dr. เงินถอนใช้ส่วนตัว (3201) / Cr. เงินสด/ธนาคาร (1101/1102) — <strong>ไม่ถูกนำไปหักเป็นค่าใช้จ่ายในงบ P&amp;L</strong>';
          }
        };
        overlay.querySelectorAll('[data-eq-act]').forEach((b) => {
          b.onclick = () => {
            action = b.dataset.eqAct;
            sync();
          };
        });
        sync();

        overlay.querySelector('#eq-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const btn = overlay.querySelector('#eq-submit');
          btn.disabled = true;
          try {
            const attachments = await uploadJvAttachment(overlay.querySelector('#eq-slip'), 'สลิปเติมทุน-ถอนส่วนตัว');
            const fd = new FormData(e.target);
            const r = await api.post('/api/ledger/equity', {
              action,
              amount: Number(fd.get('amount')),
              entryDate: fd.get('entryDate'),
              paymentAccountCode: fd.get('paymentAccountCode'),
              description: fd.get('description'),
              attachments,
            });
            toast(r.message);
            close();
            notifyAndReload();
          } catch (err) {
            toast(err.message, 'error');
            btn.disabled = false;
          }
        });
      },
    });
  }

  async function openManualJvModal() {
    const allAccs = (await ensureAccounts()).filter((a) => a.isActive !== false);
    const lines = [
      { accountCode: '', debit: '', credit: '', memo: '' },
      { accountCode: '', debit: '', credit: '', memo: '' },
    ];

    openModal({
      title: 'ลงรายการสมุดรายวันทั่วไป / ปรับปรุง (Manual JV)',
      subtitle: 'ยอดรวมเดบิต (Dr.) ต้องเท่ากับยอดรวมเครดิต (Cr.) ทุกครั้ง',
      size: 'xl',
      bodyHtml: `
        <form id="mjv-form" class="space-y-3 text-sm">
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div><label class="form-label">วันที่ *</label><input type="date" name="entryDate" value="${getTodayTh()}" required class="input-field" /></div>
            <div><label class="form-label">ช่องทาง</label>
              <select name="paymentChannel" class="input-field">
                <option value="NONE">ไม่ระบุ (รายการปรับปรุง)</option>
                <option value="CASH">เงินสด</option>
                <option value="BANK_TRANSFER">โอนธนาคาร</option>
                <option value="FINANCE">ไฟแนนซ์</option>
              </select>
            </div>
            <div><label class="form-label">เลขที่อ้างอิง</label><input name="refDocNo" class="input-field tabular-nums" /></div>
          </div>
          <div><label class="form-label">คำอธิบายรายการ *</label><input name="description" required class="input-field" placeholder="เช่น ปรับปรุงยอดยกมาต้นงวด / บันทึกค่าใช้จ่ายค้างจ่าย" /></div>
          <div class="rounded-xl border border-slate-200 overflow-hidden">
            <div class="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span class="text-xs font-bold text-slate-600">รายการเดบิต / เครดิต</span>
              <button type="button" id="mjv-add-line" class="btn-secondary btn-sm">+ เพิ่มบรรทัด</button>
            </div>
            <div id="mjv-lines" class="p-3 space-y-2"></div>
            <div id="mjv-balance-bar" class="px-4 py-2.5 border-t border-slate-200 text-xs font-bold flex flex-wrap justify-between gap-2 tabular-nums"></div>
          </div>
          <div><label class="form-label">ไฟล์แนบ / หลักฐาน</label><input type="file" id="mjv-slip" accept="image/*,application/pdf" multiple class="input-field text-xs py-1.5" /></div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="mjv-form" id="mjv-submit" class="btn-primary">บันทึกใบสำคัญรายวัน</button>
      `,
      onMount(overlay, close) {
        const linesBox = overlay.querySelector('#mjv-lines');
        const bar = overlay.querySelector('#mjv-balance-bar');
        const submitBtn = overlay.querySelector('#mjv-submit');

        function updateBar() {
          const dr = round2(lines.reduce((s, l) => s + Math.max(0, Number(l.debit || 0)), 0));
          const cr = round2(lines.reduce((s, l) => s + Math.max(0, Number(l.credit || 0)), 0));
          const diff = round2(dr - cr);
          const ok = dr > 0 && Math.abs(diff) <= 0.001;
          bar.className = `px-4 py-2.5 border-t border-slate-200 text-xs font-bold flex flex-wrap justify-between gap-2 tabular-nums ${
            ok ? 'bg-emerald-50 text-emerald-800' : 'bg-rose-50 text-rose-700'
          }`;
          bar.innerHTML = `
            <span>รวมเดบิต: ฿${fmtMoney(dr)} • รวมเครดิต: ฿${fmtMoney(cr)}</span>
            <span>${ok ? '✓ สมดุลพร้อมบันทึก' : `⚠ ผลต่าง ฿${fmtMoney(Math.abs(diff))}`}</span>
          `;
          submitBtn.disabled = !ok;
        }

        function renderLines() {
          linesBox.innerHTML = lines
            .map(
              (l, i) => `
            <div class="grid grid-cols-12 gap-2 items-center" data-ml="${i}">
              <div class="col-span-12 sm:col-span-5">
                <select data-mf="accountCode" class="input-field text-xs">
                  <option value="">-- เลือกรหัสบัญชี --</option>
                  ${allAccs
                    .map((a) => `<option value="${a.code}" ${l.accountCode === a.code ? 'selected' : ''}>${escapeHtml(a.code)} - ${escapeHtml(a.name)}</option>`)
                    .join('')}
                </select>
              </div>
              <div class="col-span-5 sm:col-span-2">
                <input type="number" data-mf="debit" value="${l.debit}" min="0" step="0.01" placeholder="เดบิต" class="input-field text-xs text-right tabular-nums" />
              </div>
              <div class="col-span-5 sm:col-span-2">
                <input type="number" data-mf="credit" value="${l.credit}" min="0" step="0.01" placeholder="เครดิต" class="input-field text-xs text-right tabular-nums" />
              </div>
              <div class="col-span-10 sm:col-span-2">
                <input data-mf="memo" value="${escapeHtml(l.memo)}" placeholder="หมายเหตุ" class="input-field text-xs" />
              </div>
              <div class="col-span-2 sm:col-span-1 text-right">
                <button type="button" data-mdel="${i}" ${lines.length <= 2 ? 'disabled' : ''} class="p-1.5 text-slate-400 hover:text-rose-600 disabled:opacity-30"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
              </div>
            </div>
          `
            )
            .join('');

          linesBox.querySelectorAll('[data-ml]').forEach((row) => {
            const idx = Number(row.dataset.ml);
            row.querySelectorAll('[data-mf]').forEach((inp) => {
              const evt = inp.tagName === 'SELECT' ? 'change' : 'input';
              inp.addEventListener(evt, () => {
                lines[idx][inp.dataset.mf] = inp.value;
                if (inp.dataset.mf === 'debit' && Number(inp.value) > 0) {
                  lines[idx].credit = '';
                  row.querySelector('[data-mf="credit"]').value = '';
                } else if (inp.dataset.mf === 'credit' && Number(inp.value) > 0) {
                  lines[idx].debit = '';
                  row.querySelector('[data-mf="debit"]').value = '';
                }
                updateBar();
              });
            });
          });
          linesBox.querySelectorAll('[data-mdel]').forEach((b) => {
            b.onclick = () => {
              if (lines.length <= 2) return;
              lines.splice(Number(b.dataset.mdel), 1);
              renderLines();
            };
          });
          refreshIcons();
          updateBar();
        }

        overlay.querySelector('#mjv-add-line').onclick = () => {
          lines.push({ accountCode: '', debit: '', credit: '', memo: '' });
          renderLines();
        };
        renderLines();

        overlay.querySelector('#mjv-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const clean = lines.filter((l) => l.accountCode && (Number(l.debit) > 0 || Number(l.credit) > 0));
          if (clean.length < 2) {
            toast('กรุณาเลือกบัญชีและกรอกยอดอย่างน้อย 2 บรรทัด', 'warning');
            return;
          }
          submitBtn.disabled = true;
          try {
            const attachments = await uploadJvAttachment(overlay.querySelector('#mjv-slip'), 'หลักฐานใบสำคัญรายวัน');
            const fd = new FormData(e.target);
            const r = await api.post('/api/ledger/entries', {
              entryDate: fd.get('entryDate'),
              entryType: 'MANUAL_ADJUSTMENT',
              paymentChannel: fd.get('paymentChannel'),
              refDocNo: fd.get('refDocNo'),
              description: fd.get('description'),
              lines: clean.map((l) => ({
                accountCode: l.accountCode,
                debit: Number(l.debit || 0),
                credit: Number(l.credit || 0),
                memo: l.memo,
              })),
              attachments,
            });
            toast(r.message);
            close();
            notifyAndReload();
          } catch (err) {
            toast(err.message, 'error');
            updateBar();
          }
        });
      },
    });
  }

  renderShell();
  await load();
}
