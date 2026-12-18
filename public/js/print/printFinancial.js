import {
  escapeHtml,
  fmtMoney,
  fmtInt,
  fmtDate,
  bahtText,
  statusLabel,
  DOC_TYPE_LABELS,
} from '../utils/format.js';

const ENTRY_TYPE_LABELS = {
  AUTO_PURCHASE: 'รับซื้อ/จ่ายเจ้าหนี้',
  AUTO_PREP_COST: 'ต้นทุนเตรียมรถ/เบิกอะไหล่',
  AUTO_BOOKING: 'รับเงินจอง/มัดจำ',
  AUTO_DELIVERY: 'ส่งมอบรถ (รับรู้รายได้)',
  AUTO_FINANCE_RECEIPT: 'รับเงินไฟแนนซ์/ลูกหนี้',
  AUTO_POS: 'ขายหน้าร้าน POS',
  AUTO_SERVICE_JOB: 'ใบงานช่าง/ซ่อม',
  MANUAL_EXPENSE: 'ค่าใช้จ่ายดำเนินงาน',
  MANUAL_FINANCE_COM: 'รายได้ค่าคอมไฟแนนซ์',
  MANUAL_EQUITY: 'เงินทุน / ถอนใช้ส่วนตัว',
  MANUAL_ADJUSTMENT: 'รายการปรับปรุง/ทั่วไป',
  REVERSAL: 'ใบสำคัญกลับรายการ (VOID)',
};

const REG_LABELS = {
  PENDING_DOC: 'รอชุดจดทะเบียน',
  AT_DLT: 'ยื่นขนส่งแล้ว',
  REGISTERED: 'จดทะเบียนแล้ว',
  TRANSFER_IN_PROGRESS: 'กำลังโอน',
  COMPLETED: 'เรียบร้อย',
};

const GREENBOOK_LABELS = {
  NOT_RECEIVED: 'ยังไม่ได้รับเล่ม',
  IN_SAFE: 'ในตู้เซฟร้าน',
  AT_FINANCE: 'ส่งไฟแนนซ์แล้ว',
  AT_DLT: 'อยู่ที่ขนส่งฯ',
  HANDED_TO_CUSTOMER: 'ส่งมอบลูกค้าแล้ว',
};

export function renderJournalEntryPrint(e, { headerBlock, signatureBlock }) {
  return `
    ${e.status === 'VOIDED' ? '<div class="void-stamp">VOIDED / ยกเลิก</div>' : ''}
    ${headerBlock({
      title: e.entryType === 'MANUAL_EXPENSE' ? 'ใบสำคัญจ่าย / บันทึกค่าใช้จ่าย (JV)' : 'ใบสำคัญรายวันทั่วไป (JOURNAL VOUCHER)',
      subtitle: ENTRY_TYPE_LABELS[e.entryType] || e.entryType,
      docNo: e.entryNo,
      date: e.entryDate,
    })}

    <div class="info-grid">
      <div class="info-row"><span class="info-label">คำอธิบายรายการ:</span><span class="font-bold">${escapeHtml(e.description)}</span></div>
      <div class="info-row"><span class="info-label">ผู้รับเงิน / คู่ค้า:</span><span>${escapeHtml(e.partyName || '-')}</span></div>
      <div class="info-row"><span class="info-label">เอกสารอ้างอิง:</span><span class="tabular-nums">${escapeHtml(e.refDocNo || '-')}</span></div>
      <div class="info-row"><span class="info-label">สถานะ / ผู้บันทึก:</span><span><strong>${escapeHtml(e.status)}</strong> • ${escapeHtml(e.createdBy?.fullName || '-')}</span></div>
    </div>

    <table class="print-table">
      <thead>
        <tr>
          <th style="width:75px;">รหัสบัญชี</th>
          <th>ชื่อบัญชี</th>
          <th>คำอธิบายย่อย</th>
          <th style="width:110px;" class="text-right">เดบิต (Dr.)</th>
          <th style="width:110px;" class="text-right">เครดิต (Cr.)</th>
        </tr>
      </thead>
      <tbody>
        ${(e.lines || [])
          .map(
            (l) => `
          <tr>
            <td class="tabular-nums font-bold">${escapeHtml(l.accountCode)}</td>
            <td style="${l.credit > 0 ? 'padding-left:22px;' : 'font-weight:600;'}">${escapeHtml(l.accountName)}</td>
            <td>${escapeHtml(l.memo || '-')}</td>
            <td class="text-right tabular-nums">${l.debit > 0 ? fmtMoney(l.debit) : '-'}</td>
            <td class="text-right tabular-nums">${l.credit > 0 ? fmtMoney(l.credit) : '-'}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
      <tfoot>
        <tr style="background:#f1f5f9; font-weight:700;">
          <td colspan="3" class="text-right">รวมทั้งสิ้น (ตัวอักษร: ${escapeHtml(bahtText(e.totalDebit))})</td>
          <td class="text-right tabular-nums">${fmtMoney(e.totalDebit)}</td>
          <td class="text-right tabular-nums">${fmtMoney(e.totalCredit)}</td>
        </tr>
      </tfoot>
    </table>

    ${e.status === 'VOIDED' ? `<div class="note-box" style="color:#be123c;"><strong>เหตุผลที่ยกเลิก (VOID):</strong> ${escapeHtml(e.voidReason || '-')}</div>` : ''}

    ${signatureBlock([
      { role: 'ผู้จัดทำ / ผู้บันทึก', name: e.createdBy?.fullName },
      { role: 'ผู้ตรวจสอบ (ฝ่ายบัญชี)', name: '' },
      { role: 'ผู้อนุมัติ (ฝ่ายบริหาร)', name: '' },
    ])}
  `;
}

export function renderPnlPrint(d, { headerBlock, signatureBlock }) {
  const row = (r) => `
    <tr>
      <td style="width:70px;" class="tabular-nums">${escapeHtml(r.code)}</td>
      <td>${escapeHtml(r.name)}</td>
      <td style="width:120px;" class="text-right tabular-nums">${fmtMoney(r.amount)}</td>
    </tr>
  `;
  const ch = d.revenue?.channelTotals || {};

  return `
    ${headerBlock({
      title: 'งบกำไรขาดทุน (PROFIT & LOSS)',
      subtitle: `สำหรับงวดวันที่ ${fmtDate(d.period.dateFrom)} ถึง ${fmtDate(d.period.dateTo)}`,
      docNo: `PNL-${d.period.dateTo}`,
      date: new Date().toISOString(),
    })}

    <div class="info-grid">
      <div class="info-row"><span class="info-label">รายได้รวม:</span><span class="tabular-nums font-bold">${fmtMoney(d.revenue.totalRevenue)} บาท</span></div>
      <div class="info-row"><span class="info-label">กำไรขั้นต้น:</span><span class="tabular-nums font-bold">${fmtMoney(d.grossProfit)} บาท (${Number(d.grossMarginPct || 0).toFixed(2)}%)</span></div>
      <div class="info-row"><span class="info-label">รายได้ช่องทางสด/โอน:</span><span class="tabular-nums">${fmtMoney(ch.cashAndBank?.total || 0)} บาท</span></div>
      <div class="info-row"><span class="info-label">รายได้ช่องทางไฟแนนซ์:</span><span class="tabular-nums">${fmtMoney(ch.finance?.total || 0)} บาท</span></div>
    </div>

    <table class="print-table compact">
      <thead><tr><th>รหัส</th><th>รายการบัญชี</th><th class="text-right">จำนวนเงิน (บาท)</th></tr></thead>
      <tbody>
        <tr style="background:#eff6ff; font-weight:700;"><td colspan="3">1. รายได้จากการขายและบริการ</td></tr>
        ${d.revenue.salesRevenue.map(row).join('')}
        ${d.revenue.financeIncome.map(row).join('')}
        ${d.revenue.serviceRevenue.map(row).join('')}
        <tr style="background:#f8fafc; font-weight:700;"><td colspan="2" class="text-right">รวมรายได้ทั้งสิ้น</td><td class="text-right tabular-nums">${fmtMoney(d.revenue.totalRevenue)}</td></tr>

        <tr style="background:#fff1f2; font-weight:700;"><td colspan="3">2. หัก ต้นทุนขาย (COGS)</td></tr>
        ${d.cogs.items.map(row).join('')}
        <tr style="background:#f8fafc; font-weight:700;"><td colspan="2" class="text-right">รวมต้นทุนขาย</td><td class="text-right tabular-nums">-${fmtMoney(d.cogs.totalCogs)}</td></tr>
        <tr style="background:#e0f2fe; font-weight:700;"><td colspan="2" class="text-right">กำไรขั้นต้น (Gross Profit — ${Number(d.grossMarginPct || 0).toFixed(2)}%)</td><td class="text-right tabular-nums">${fmtMoney(d.grossProfit)}</td></tr>

        <tr style="background:#fffbeb; font-weight:700;"><td colspan="3">3. หัก ค่าใช้จ่ายในการขาย (52xx)</td></tr>
        ${d.expenses.sellingExpenses.map(row).join('')}
        <tr style="background:#f8fafc; font-weight:700;"><td colspan="2" class="text-right">รวมค่าใช้จ่ายในการขาย</td><td class="text-right tabular-nums">-${fmtMoney(d.expenses.totalSellingExpenses)}</td></tr>

        <tr style="background:#fffbeb; font-weight:700;"><td colspan="3">4. หัก ค่าใช้จ่ายในการบริหาร (53xx)</td></tr>
        ${d.expenses.adminExpenses.map(row).join('')}
        <tr style="background:#f8fafc; font-weight:700;"><td colspan="2" class="text-right">รวมค่าใช้จ่ายในการบริหาร</td><td class="text-right tabular-nums">-${fmtMoney(d.expenses.totalAdminExpenses)}</td></tr>

        <tr style="background:${d.netProfit >= 0 ? '#dcfce7' : '#ffe4e6'}; font-weight:700; font-size:13.5px;">
          <td colspan="2" class="text-right">กำไร (ขาดทุน) สุทธิของกิจการ (${Number(d.netMarginPct || 0).toFixed(2)}%)</td>
          <td class="text-right tabular-nums">${fmtMoney(d.netProfit)}</td>
        </tr>
      </tbody>
    </table>

    <div class="note-box" style="margin-top:8px;">
      <strong>หมายเหตุ (ไม่รวมในงบกำไรขาดทุน):</strong> เงินถอนใช้ส่วนตัวเจ้าของ (3201) ในงวดนี้: <strong>${fmtMoney(d.memo?.ownerDrawingsInPeriod || 0)} บาท</strong>
      • เงินมัดจำ/เงินจองรับล่วงหน้า (2201 — ยังไม่ส่งมอบ): <strong>${fmtMoney(d.memo?.unearnedDepositsBalance || 0)} บาท</strong>
    </div>

    ${signatureBlock([
      { role: 'ผู้จัดทำรายงาน', name: '' },
      { role: 'ผู้ตรวจสอบ (ฝ่ายบัญชี)', name: '' },
      { role: 'ผู้บริหาร / กรรมการ', name: '' },
    ])}
  `;
}

export function renderBalanceSheetPrint(d, { headerBlock, signatureBlock }) {
  const row = (r, neg = false) => `
    <tr>
      <td style="width:65px;" class="tabular-nums">${escapeHtml(r.code)}</td>
      <td>${escapeHtml(r.name)}</td>
      <td style="width:110px;" class="text-right tabular-nums">${neg ? '-' : ''}${fmtMoney(r.amount)}</td>
    </tr>
  `;
  return `
    ${headerBlock({
      title: 'งบดุลย่อ / สถานะการเงิน',
      subtitle: `BALANCE SHEET • ณ วันที่ ${fmtDate(d.asOf)}`,
      docNo: `BS-${d.asOf}`,
      date: `${d.asOf}T12:00:00+07:00`,
    })}

    <div class="note-box" style="margin-bottom:8px;">
      <strong>ตรวจสอบสมการบัญชี:</strong> ${d.isBalanced ? 'สมดุล (Balance)' : `ผลต่าง ${fmtMoney(d.difference)}`}
      — สินทรัพย์ <strong>${fmtMoney(d.assets.totalAssets)}</strong> = หนี้สิน <strong>${fmtMoney(d.liabilities.totalLiabilities)}</strong> + ส่วนของเจ้าของ <strong>${fmtMoney(d.equity.totalEquity)}</strong>
    </div>

    <div class="section-title">ฝั่งสินทรัพย์ (ASSETS)</div>
    <table class="print-table compact">
      <thead><tr><th>รหัส</th><th>รายการสินทรัพย์</th><th class="text-right">ยอดคงเหลือ (บาท)</th></tr></thead>
      <tbody>
        ${d.assets.currentAssets.map((r) => row(r)).join('')}
        ${d.assets.inventoryAssets.map((r) => row(r)).join('')}
        <tr style="background:#dcfce7; font-weight:700;"><td colspan="2" class="text-right">รวมสินทรัพย์ทั้งสิ้น</td><td class="text-right tabular-nums">${fmtMoney(d.assets.totalAssets)}</td></tr>
      </tbody>
    </table>

    <div class="section-title">ฝั่งหนี้สินและส่วนของเจ้าของ (LIABILITIES &amp; EQUITY)</div>
    <table class="print-table compact">
      <thead><tr><th>รหัส</th><th>รายการหนี้สิน / เงินทุน</th><th class="text-right">ยอดคงเหลือ (บาท)</th></tr></thead>
      <tbody>
        <tr style="background:#fffbeb; font-weight:700;"><td colspan="3">หนี้สิน</td></tr>
        ${d.liabilities.items.map((r) => row(r)).join('')}
        <tr style="background:#f8fafc; font-weight:700;"><td colspan="2" class="text-right">รวมหนี้สิน</td><td class="text-right tabular-nums">${fmtMoney(d.liabilities.totalLiabilities)}</td></tr>
        <tr style="background:#faf5ff; font-weight:700;"><td colspan="3">ส่วนของเจ้าของ</td></tr>
        ${d.equity.capitalRows.map((r) => row(r)).join('')}
        ${d.equity.drawingRows.map((r) => row(r, true)).join('')}
        <tr><td>-</td><td>กำไร (ขาดทุน) สะสมสุทธิ</td><td class="text-right tabular-nums">${fmtMoney(d.equity.retainedEarnings)}</td></tr>
        <tr style="background:#f8fafc; font-weight:700;"><td colspan="2" class="text-right">รวมส่วนของเจ้าของ</td><td class="text-right tabular-nums">${fmtMoney(d.equity.totalEquity)}</td></tr>
        <tr style="background:#e0f2fe; font-weight:700;"><td colspan="2" class="text-right">รวมหนี้สินและส่วนของเจ้าของ</td><td class="text-right tabular-nums">${fmtMoney(d.totalLiabilitiesAndEquity)}</td></tr>
      </tbody>
    </table>

    ${signatureBlock([
      { role: 'ผู้จัดทำรายงาน', name: '' },
      { role: 'ผู้ตรวจสอบ (ฝ่ายบัญชี)', name: '' },
      { role: 'ผู้บริหาร / กรรมการ', name: '' },
    ])}
  `;
}

export function renderExecutiveReportPrint(exec, section, { headerBlock, signatureBlock }) {
  const sig = signatureBlock([
    { role: 'ผู้จัดทำรายงาน', name: '' },
    { role: 'ฝ่ายบัญชีผู้ตรวจสอบ', name: '' },
    { role: 'ผู้บริหาร', name: '' },
  ]);

  if (section === 'aging') {
    const { rows, totals: t } = exec.agingStock;
    return `
      ${headerBlock({ title: 'รายงานรถค้างสต็อก & เงินจม', subtitle: `ณ วันที่ ${fmtDate(exec.asOf)}`, docNo: `EXEC-AGING-${exec.asOf}`, date: new Date().toISOString() })}
      <div class="info-grid">
        <div class="info-row"><span class="info-label">เงินจมรวมทั้งหมด:</span><span class="tabular-nums font-bold">${fmtMoney(t.totalCapitalTiedUp)} บาท</span></div>
        <div class="info-row"><span class="info-label">เงินจมในรถ / อะไหล่:</span><span class="tabular-nums">${fmtMoney(t.vehicleCapitalTiedUp)} (${t.vehicleCount} คัน) / ${fmtMoney(t.partsCapitalTiedUp)} บาท</span></div>
      </div>
      <table class="print-table compact">
        <thead><tr><th>ที่</th><th>รุ่นรถ / สี</th><th>VIN</th><th>สภาพ</th><th>สถานะ</th><th>รับเข้า</th><th class="text-right">ค้าง(วัน)</th><th class="text-right">ทุนซื้อ</th><th class="text-right">เก็บงาน</th><th class="text-right">เงินจมรวม</th><th class="text-right">ราคาขาย</th></tr></thead>
        <tbody>
          ${rows.map((r, i) => `<tr><td class="text-center">${i + 1}</td><td>${escapeHtml(r.label)}</td><td class="tabular-nums">${escapeHtml(r.vin)}</td><td>${escapeHtml(DOC_TYPE_LABELS[r.condition])}</td><td>${escapeHtml(statusLabel(r.status))}</td><td class="tabular-nums">${fmtDate(r.receivedAt)}</td><td class="text-right tabular-nums font-bold">${r.agingDays}</td><td class="text-right tabular-nums">${fmtMoney(r.purchaseCost)}</td><td class="text-right tabular-nums">${fmtMoney(r.reconCost)}</td><td class="text-right tabular-nums font-bold">${fmtMoney(r.totalCost)}</td><td class="text-right tabular-nums">${fmtMoney(r.sellingPrice)}</td></tr>`).join('')}
        </tbody>
      </table>
      ${sig}
    `;
  }

  if (section === 'unit_profit') {
    const { rows, totals: t } = exec.unitProfit;
    return `
      ${headerBlock({ title: 'รายงานกำไรสุทธิรายคัน (Unit Profit)', subtitle: `ณ วันที่ ${fmtDate(exec.asOf)} • ${fmtInt(t.count)} คัน`, docNo: `EXEC-UP-${exec.asOf}`, date: new Date().toISOString() })}
      <div class="info-grid">
        <div class="info-row"><span class="info-label">รายได้ + ค่าคอม 4201:</span><span class="tabular-nums font-bold">${fmtMoney(t.totalIncome)} บาท</span></div>
        <div class="info-row"><span class="info-label">ต้นทุนรวม + ของแถม/คอมขาย:</span><span class="tabular-nums font-bold">${fmtMoney(t.totalCostAll)} บาท</span></div>
        <div class="info-row"><span class="info-label">กำไรสุทธิรวม:</span><span class="tabular-nums font-bold">${fmtMoney(t.netProfit)} บาท</span></div>
        <div class="info-row"><span class="info-label">เฉลี่ย/คัน (% Margin):</span><span class="tabular-nums">${fmtMoney(t.avgProfit)} บาท (${t.avgMarginPct}%)</span></div>
      </div>
      <table class="print-table compact">
        <thead><tr><th>ใบขาย</th><th>รุ่นรถ / ลูกค้า</th><th>VIN</th><th class="text-right">ทุนซื้อ</th><th class="text-right">เก็บงาน/ชุดแต่ง</th><th class="text-right">ของแถม/คอมขาย</th><th class="text-right">ต้นทุนรวม</th><th class="text-right">ราคาขาย</th><th class="text-right">คอม 4201</th><th class="text-right">กำไรสุทธิ</th><th class="text-right">%</th></tr></thead>
        <tbody>
          ${rows.map((r) => `<tr><td class="tabular-nums">${escapeHtml(r.docNo)}</td><td>${escapeHtml(r.vehicleLabel)} (${escapeHtml(r.customerName)})</td><td class="tabular-nums">${escapeHtml(r.vin)}</td><td class="text-right tabular-nums">${fmtMoney(r.purchaseCost)}</td><td class="text-right tabular-nums">${fmtMoney(r.reconCost + r.accessoryCost + r.otherCost)}</td><td class="text-right tabular-nums">${fmtMoney(r.freebieCost + r.salesCommCost)}</td><td class="text-right tabular-nums">${fmtMoney(r.totalCostAll)}</td><td class="text-right tabular-nums">${fmtMoney(r.saleRevenue)}</td><td class="text-right tabular-nums">${fmtMoney(r.financeCommission)}</td><td class="text-right tabular-nums font-bold">${fmtMoney(r.netProfit)}</td><td class="text-right tabular-nums">${r.marginPct}%</td></tr>`).join('')}
        </tbody>
      </table>
      ${sig}
    `;
  }

  if (section === 'finance_ar') {
    const { rows, totals: t } = exec.financeArAging;
    return `
      ${headerBlock({ title: 'รายงานไฟแนนซ์ค้างรับ (Finance AR Aging)', subtitle: `ณ วันที่ ${fmtDate(exec.asOf)}`, docNo: `EXEC-FAR-${exec.asOf}`, date: new Date().toISOString() })}
      <div class="info-grid">
        <div class="info-row"><span class="info-label">ยอดค้างรับรวม:</span><span class="tabular-nums font-bold">${fmtMoney(t.totalOutstanding)} บาท (${t.count} ใบ)</span></div>
        <div class="info-row"><span class="info-label">เกินกำหนด:</span><span class="tabular-nums font-bold">${fmtMoney(t.overdueAmount)} บาท (${t.overdueCount} ใบ)</span></div>
      </div>
      <table class="print-table compact">
        <thead><tr><th>เลขที่ AR</th><th>บริษัทไฟแนนซ์</th><th>อ้างอิง</th><th>วันที่ตั้งเบิก</th><th>ครบกำหนด</th><th class="text-right">รอ(วัน)</th><th class="text-right">ยอดตั้งเบิก</th><th class="text-right">ค้างรับ</th></tr></thead>
        <tbody>
          ${rows.map((r) => `<tr><td class="tabular-nums font-bold">${escapeHtml(r.docNo)}</td><td>${escapeHtml(r.partyName)}</td><td class="tabular-nums">${escapeHtml(r.refDocNo)}</td><td class="tabular-nums">${fmtDate(r.issueDate)}</td><td class="tabular-nums">${r.dueDate ? fmtDate(r.dueDate) : '-'}</td><td class="text-right tabular-nums">${r.daysWaiting}</td><td class="text-right tabular-nums">${fmtMoney(r.grandTotal)}</td><td class="text-right tabular-nums font-bold">${fmtMoney(r.remaining)}</td></tr>`).join('')}
        </tbody>
      </table>
      ${sig}
    `;
  }

  if (section === 'overdue_docs') {
    const { pendingTransfers, expiringPolicies } = exec.overdueDocs;
    return `
      ${headerBlock({ title: 'รายงานทะเบียน / โอนเล่มเขียวเกินนัด', subtitle: `ณ วันที่ ${fmtDate(exec.asOf)}`, docNo: `EXEC-DOC-${exec.asOf}`, date: new Date().toISOString() })}
      <div class="section-title">รถส่งมอบแล้วที่รอทะเบียน / โอนเล่ม (${pendingTransfers.length} คัน)</div>
      <table class="print-table compact">
        <thead><tr><th>รุ่นรถ</th><th>VIN / ทะเบียน</th><th>ลูกค้า / โทร</th><th>ใบส่งมอบ</th><th class="text-right">ผ่านมา(วัน)</th><th>สถานะทะเบียน</th><th>ที่อยู่เล่มเขียว</th></tr></thead>
        <tbody>
          ${pendingTransfers.map((r) => `<tr><td>${escapeHtml(r.vehicleLabel)}</td><td class="tabular-nums">${escapeHtml(r.vin)} / ${escapeHtml(r.licensePlate)}</td><td>${escapeHtml(r.customerName)} (${escapeHtml(r.customerPhone || '-')})</td><td class="tabular-nums">${escapeHtml(r.deliveryDocNo)}</td><td class="text-right tabular-nums font-bold">${r.daysSinceDelivery}</td><td>${escapeHtml(REG_LABELS[r.registrationStatus] || r.registrationStatus)}</td><td>${escapeHtml(GREENBOOK_LABELS[r.greenBookLocation] || r.greenBookLocation)}</td></tr>`).join('')}
        </tbody>
      </table>
      <div class="section-title">พ.ร.บ. / ประกันรถหายใกล้หมดอายุ (${expiringPolicies.length} คัน)</div>
      <table class="print-table compact">
        <thead><tr><th>รุ่นรถ</th><th>VIN</th><th>หมดอายุ พ.ร.บ.</th><th>หมดอายุประกันรถหาย</th></tr></thead>
        <tbody>
          ${expiringPolicies.map((r) => `<tr><td>${escapeHtml(r.vehicleLabel)}</td><td class="tabular-nums">${escapeHtml(r.vin)}</td><td class="tabular-nums">${r.prbExpiry ? fmtDate(r.prbExpiry) : '-'}</td><td class="tabular-nums">${r.theftInsuranceExpiry ? fmtDate(r.theftInsuranceExpiry) : '-'}</td></tr>`).join('')}
        </tbody>
      </table>
      ${sig}
    `;
  }

  const cd = exec.cashAndDrawings;
  return `
    ${headerBlock({ title: 'สรุปกระแสเงินสดและเงินถอนเจ้าของ', subtitle: `ณ วันที่ ${fmtDate(cd.asOf)}`, docNo: `EXEC-CASH-${cd.asOf}`, date: new Date().toISOString() })}
    <div class="info-grid">
      <div class="info-row"><span class="info-label">เงินสด (1101):</span><span class="tabular-nums font-bold">${fmtMoney(cd.cash1101)} บาท</span></div>
      <div class="info-row"><span class="info-label">เงินฝากธนาคาร (1102):</span><span class="tabular-nums font-bold">${fmtMoney(cd.bank1102)} บาท</span></div>
      <div class="info-row"><span class="info-label">เงินจองลูกค้า (2201):</span><span class="tabular-nums font-bold">${fmtMoney(cd.deposits2201)} บาท</span></div>
      <div class="info-row"><span class="info-label">เงินสดสุทธิใช้ได้จริง:</span><span class="tabular-nums font-bold">${fmtMoney(cd.freeCashAfterDeposits)} บาท</span></div>
      <div class="info-row"><span class="info-label">เงินทุนเจ้าของ (3101):</span><span class="tabular-nums font-bold">${fmtMoney(cd.ownerCapital3101)} บาท</span></div>
      <div class="info-row"><span class="info-label">เงินถอนส่วนตัวสะสม (3201):</span><span class="tabular-nums font-bold">${fmtMoney(cd.ownerDrawings3201)} บาท</span></div>
    </div>
    <div class="section-title">ประวัติการเติมทุน / ถอนเงินส่วนตัวล่าสุด</div>
    <table class="print-table compact">
      <thead><tr><th>วันที่</th><th>เลขที่ JV</th><th>ประเภท</th><th>คำอธิบาย</th><th class="text-right">จำนวนเงิน</th><th>สถานะ</th></tr></thead>
      <tbody>
        ${(cd.recentEquityEntries || []).map((e) => `<tr><td class="tabular-nums">${fmtDate(e.entryDate)}</td><td class="tabular-nums">${escapeHtml(e.entryNo)}</td><td>${e.refDocType === 'CAPITAL_IN' ? 'เติมทุน (3101)' : 'ถอนส่วนตัว (3201)'}</td><td>${escapeHtml(e.description)}</td><td class="text-right tabular-nums font-bold">${fmtMoney(e.totalDebit)}</td><td>${escapeHtml(e.status)}</td></tr>`).join('')}
      </tbody>
    </table>
    ${sig}
  `;
}
