import { api } from '../api.js';
import {
  escapeHtml,
  fmtMoney,
  fmtInt,
  fmtDate,
  bahtText,
  statusLabel,
  DOC_TYPE_LABELS,
  PAYMENT_METHOD_LABELS,
  PAYMENT_TYPE_LABELS,
  CHECKLIST_STATUS_LABELS,
  CLAIM_CATEGORY_LABELS,
} from '../utils/format.js';

const params = new URLSearchParams(window.location.search);
const docType = (params.get('type') || '').toUpperCase();
const docId = params.get('id') || '';
let copyMode = params.get('copy') === '1' ? 'COPY' : 'ORIGINAL';

let shop = null;
let currentData = null;

function headerBlock({ title, subtitle, docNo, date, showCopy = false }) {
  return `
    <div class="doc-header">
      <div>
        <h1 class="shop-brand">${escapeHtml(shop.shopName || 'BW MOTOR')}</h1>
        <div class="shop-meta">
          <div>${escapeHtml(shop.branchName || 'สำนักงานใหญ่')} • โทร. ${escapeHtml(shop.phone || '-')}</div>
          <div>${escapeHtml(shop.address || '')}</div>
          <div>เลขประจำตัวผู้เสียภาษีอากร: <strong class="tabular-nums">${escapeHtml(shop.taxId || '-')}</strong></div>
        </div>
      </div>
      <div class="doc-title-box">
        ${
          showCopy
            ? `<div class="copy-badge">${copyMode === 'COPY' ? 'สำเนา / COPY' : 'ต้นฉบับ / ORIGINAL'}</div>`
            : ''
        }
        <h2 class="doc-title">${escapeHtml(title)}</h2>
        ${subtitle ? `<div class="doc-subtitle">${escapeHtml(subtitle)}</div>` : ''}
        <div class="doc-meta-box tabular-nums">
          <div><strong>เลขที่เอกสาร:</strong> ${escapeHtml(docNo || '-')}</div>
          <div><strong>วันที่เอกสาร:</strong> ${fmtDate(date)}</div>
        </div>
      </div>
    </div>
  `;
}

function signatureBlock(signers) {
  return `
    <div class="sig-grid">
      ${signers
        .map(
          (s) => `
        <div class="sig-box">
          <div class="sig-role">${escapeHtml(s.role)}</div>
          <div>
            <div class="sig-line"></div>
            <div class="sig-name">(${escapeHtml(s.name || '....................................................')})</div>
            <div class="sig-date">วันที่ ......... / ......... / .............</div>
          </div>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

// 1. ใบประเมินและอนุมัติซื้อ (Doc 1 + PO)
function renderAppraisal(d) {
  const isUsed = d.docType === 'USED_APPRAISAL';
  const title = isUsed
    ? 'ใบประเมินและอนุมัติซื้อรถมือ 2'
    : d.docType === 'NEW_BIKE_PO'
    ? 'ใบสั่งซื้อรถจักรยานยนต์ใหม่ (PO)'
    : 'ใบสั่งซื้ออะไหล่และชุดแต่ง (PO)';

  const grandTotal = Number(d.totalAmount || d.requestedBuyPrice || 0);
  const showCost = d.requestedBuyPrice !== undefined || d.totalAmount !== undefined;

  return `
    ${headerBlock({
      title,
      subtitle: 'เอกสารหมายเลข 1 (Purchase Appraisal / Order)',
      docNo: d.docNo,
      date: d.createdAt,
    })}

    ${
      isUsed
        ? `
      <div class="info-grid">
        <div class="info-row"><span class="info-label">ยี่ห้อ / รุ่นรถ:</span><span>${escapeHtml(d.vehicleInfo?.brand)} ${escapeHtml(d.vehicleInfo?.modelName)} ${escapeHtml(d.vehicleInfo?.subModel || '')}</span></div>
        <div class="info-row"><span class="info-label">สี / ปี (ค.ศ.):</span><span>${escapeHtml(d.vehicleInfo?.color || '-')} / ${escapeHtml(d.vehicleInfo?.year || '-')}</span></div>
        <div class="info-row"><span class="info-label">เลขตัวถัง (VIN):</span><span class="tabular-nums">${escapeHtml(d.vehicleInfo?.vin || '-')}</span></div>
        <div class="info-row"><span class="info-label">เลขเครื่องยนต์:</span><span class="tabular-nums">${escapeHtml(d.vehicleInfo?.engineNo || '-')}</span></div>
        <div class="info-row"><span class="info-label">ทะเบียน / เลขไมล์:</span><span>${escapeHtml(d.vehicleInfo?.licensePlate || '-')} / ${fmtInt(d.vehicleInfo?.mileage)} กม.</span></div>
        <div class="info-row"><span class="info-label">ประเภทการรับเข้า:</span><span>${d.isTradeIn ? 'รถตีเทิร์น (Trade-In)' : 'รับซื้อรถมือ 2 ทั่วไป'}</span></div>
        <div class="info-row"><span class="info-label">ผู้ขาย / เจ้าของเดิม:</span><span>${escapeHtml(d.sellerInfo?.name || d.supplierId?.name || '-')}</span></div>
        <div class="info-row"><span class="info-label">เบอร์โทร / บัตร:</span><span class="tabular-nums">${escapeHtml(d.sellerInfo?.phone || '-')} / ${escapeHtml(d.sellerInfo?.idCard || '-')}</span></div>
      </div>

      <div class="section-title">รายการตรวจสภาพรถและประเมินงบปรับสภาพ</div>
      <table class="print-table">
        <thead>
          <tr>
            <th style="width:40px;" class="text-center">ลำดับ</th>
            <th style="width:100px;">หมวด</th>
            <th>รายการตรวจเช็ก</th>
            <th style="width:85px;" class="text-center">ผลการตรวจ</th>
            <th>หมายเหตุ / จุดตำหนิ</th>
            <th style="width:100px;" class="text-right">ประเมินซ่อม (บาท)</th>
          </tr>
        </thead>
        <tbody>
          ${(d.inspectionChecklist || [])
            .map(
              (c, i) => `
            <tr>
              <td class="text-center">${i + 1}</td>
              <td>${escapeHtml(c.category)}</td>
              <td>${escapeHtml(c.item)}</td>
              <td class="text-center font-bold">${escapeHtml(CHECKLIST_STATUS_LABELS[c.status] || c.status)}</td>
              <td>${escapeHtml(c.note || '-')}</td>
              <td class="text-right tabular-nums">${fmtMoney(c.estimatedCost)}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>

      <div class="totals-wrap">
        <div class="baht-text-box">
          <div><strong>สถานะการอนุมัติ:</strong> ${escapeHtml(statusLabel(d.approvalStatus))} ${d.approvalNote ? '— ' + escapeHtml(d.approvalNote) : ''}</div>
          ${showCost ? `<div style="margin-top:4px;"><strong>จำนวนเงินขออนุมัติซื้อ (ตัวอักษร):</strong> (${bahtText(grandTotal)})</div>` : ''}
        </div>
        <table class="totals-table tabular-nums">
          <tr><td>งบประมาณปรับสภาพรวม</td><td class="text-right">${fmtMoney(d.estimatedReconCost)}</td></tr>
          ${
            showCost
              ? `
            <tr><td>ราคาตลาดเทียบเคียง</td><td class="text-right">${fmtMoney(d.marketComparePrice)}</td></tr>
            <tr><td>เพดานรับซื้อสูงสุด</td><td class="text-right">${fmtMoney(d.maxBuyPrice)}</td></tr>
            <tr class="grand-row"><td>ราคาขออนุมัติซื้อเข้า</td><td class="text-right">${fmtMoney(d.requestedBuyPrice)}</td></tr>
          `
              : ''
          }
        </table>
      </div>
    `
        : `
      <div class="info-grid">
        <div class="info-row"><span class="info-label">ชื่อคู่ค้า:</span><span>${escapeHtml(d.supplierId?.name || '-')}</span></div>
        <div class="info-row"><span class="info-label">เลขผู้เสียภาษี:</span><span class="tabular-nums">${escapeHtml(d.supplierId?.taxId || '-')}</span></div>
        <div class="info-row"><span class="info-label">เบอร์โทร:</span><span>${escapeHtml(d.supplierId?.phone || '-')}</span></div>
        <div class="info-row"><span class="info-label">สถานะอนุมัติ:</span><span>${escapeHtml(statusLabel(d.approvalStatus))}</span></div>
      </div>

      <table class="print-table">
        <thead>
          <tr>
            <th style="width:45px;" class="text-center">ลำดับ</th>
            <th>รายละเอียดรายการสั่งซื้อ</th>
            <th style="width:80px;" class="text-right">จำนวน</th>
            ${showCost ? '<th style="width:110px;" class="text-right">ราคา/หน่วย</th><th style="width:120px;" class="text-right">รวมเป็นเงิน</th>' : ''}
          </tr>
        </thead>
        <tbody>
          ${(d.items || [])
            .map(
              (item, i) => `
            <tr>
              <td class="text-center">${i + 1}</td>
              <td>${escapeHtml(item.name)} ${item.sku ? '(' + escapeHtml(item.sku) + ')' : ''}</td>
              <td class="text-right tabular-nums">${fmtInt(item.qty)}</td>
              ${showCost ? `<td class="text-right tabular-nums">${fmtMoney(item.unitCost)}</td><td class="text-right tabular-nums">${fmtMoney(item.totalCost)}</td>` : ''}
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
      ${
        showCost
          ? `
        <div class="totals-wrap">
          <div class="baht-text-box"><strong>จำนวนเงินรวม (ตัวอักษร):</strong> (${bahtText(grandTotal)})</div>
          <table class="totals-table tabular-nums">
            <tr class="grand-row"><td>ยอดสั่งซื้อรวมสุทธิ</td><td class="text-right">${fmtMoney(grandTotal)}</td></tr>
          </table>
        </div>
      `
          : ''
      }
    `
    }

    <div class="note-box"><strong>หมายเหตุ:</strong> ${escapeHtml(d.note || '-')}</div>

    ${signatureBlock([
      { role: 'ผู้ตรวจสอบรถ', name: d.inspectedBy?.fullName },
      { role: 'ฝ่ายจัดซื้อ', name: d.createdBy?.fullName },
      { role: 'ฝ่ายบริหารผู้อนุมัติ', name: d.approvedBy?.fullName },
    ])}
  `;
}

// 2. ใบตรวจรับและเตรียมรถ (Doc 2)
function renderPrep(d) {
  const v = d.vehicleId || {};
  const showCost = (d.issuedParts || []).some((p) => p.unitCost !== undefined) || d.externalLaborCost !== undefined;
  const partsCostSum = (d.issuedParts || []).reduce((s, p) => s + Number(p.totalCost || 0), 0);
  const totalPrepCost = partsCostSum + Number(d.externalLaborCost || 0);

  return `
    ${headerBlock({
      title: 'ใบตรวจรับและเตรียมรถ (PDI / เก็บงาน / ชุดแต่ง)',
      subtitle: `เอกสารหมายเลข 2 • ประเภท: ${DOC_TYPE_LABELS[d.prepType] || d.prepType}`,
      docNo: d.docNo,
      date: d.createdAt,
    })}

    <div class="info-grid">
      <div class="info-row"><span class="info-label">ยี่ห้อ / รุ่นรถ:</span><span>${escapeHtml(v.brand)} ${escapeHtml(v.modelSnapshot?.modelName || '')} ${escapeHtml(v.modelSnapshot?.subModel || '')}</span></div>
      <div class="info-row"><span class="info-label">สี / สภาพ / ปี:</span><span>${escapeHtml(v.color || '-')} / ${DOC_TYPE_LABELS[v.condition] || '-'} / ${v.year || '-'}</span></div>
      <div class="info-row"><span class="info-label">เลขตัวถัง (VIN):</span><span class="tabular-nums font-bold">${escapeHtml(v.vin || '-')}</span></div>
      <div class="info-row"><span class="info-label">เลขเครื่องยนต์:</span><span class="tabular-nums">${escapeHtml(v.engineNo || '-')}</span></div>
      <div class="info-row"><span class="info-label">ทะเบียน / เลขไมล์:</span><span>${escapeHtml(v.licensePlate || '-')} / ${fmtInt(v.mileage)} กม.</span></div>
      <div class="info-row"><span class="info-label">ผลการตรวจ QC:</span><span class="font-bold">${escapeHtml(statusLabel(d.qcStatus))} ${d.qcPassedAt ? '(' + fmtDate(d.qcPassedAt) + ')' : ''}</span></div>
    </div>

    <div class="section-title">1. รายการตรวจเช็กมาตรฐาน (PDI / Recon / QC Checklist)</div>
    <table class="print-table">
      <thead>
        <tr><th style="width:45px;" class="text-center">ลำดับ</th><th style="width:70px;" class="text-center">สถานะ</th><th>รายการตรวจสอบ</th><th>หมายเหตุ</th></tr>
      </thead>
      <tbody>
        ${(d.checklistItems || [])
          .map(
            (c, i) => `
          <tr>
            <td class="text-center">${i + 1}</td>
            <td class="text-center"><span class="chk-box">${c.checked ? '✓' : '&nbsp;'}</span></td>
            <td>${escapeHtml(c.item)}</td>
            <td>${escapeHtml(c.note || '-')}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>

    <div class="section-title">2. รายการเบิกอะไหล่ / ชุดแต่งเข้าตัวรถ</div>
    <table class="print-table">
      <thead>
        <tr>
          <th style="width:45px;" class="text-center">ลำดับ</th>
          <th style="width:120px;">รหัสสินค้า (SKU)</th>
          <th>ชื่ออะไหล่ / ชุดแต่ง</th>
          <th style="width:70px;" class="text-right">จำนวน</th>
          ${showCost ? '<th style="width:100px;" class="text-right">ต้นทุน/หน่วย</th><th style="width:110px;" class="text-right">รวม (บาท)</th>' : ''}
        </tr>
      </thead>
      <tbody>
        ${
          (d.issuedParts || []).length
            ? d.issuedParts
                .map(
                  (p, i) => `
              <tr>
                <td class="text-center">${i + 1}</td>
                <td class="tabular-nums">${escapeHtml(p.sku)}</td>
                <td>${escapeHtml(p.name)}</td>
                <td class="text-right tabular-nums">${fmtInt(p.qty)}</td>
                ${showCost ? `<td class="text-right tabular-nums">${fmtMoney(p.unitCost)}</td><td class="text-right tabular-nums">${fmtMoney(p.totalCost)}</td>` : ''}
              </tr>
            `
                )
                .join('')
            : `<tr><td colspan="${showCost ? 6 : 4}" class="text-center">- ไม่มีการเบิกอะไหล่/ชุดแต่ง -</td></tr>`
        }
      </tbody>
    </table>

    ${
      showCost
        ? `
      <div class="totals-wrap">
        <div class="baht-text-box">
          <strong>ค่าแรง/ซ่อมภายนอก:</strong> ${escapeHtml(d.externalLaborNote || '-')}
          <div style="margin-top:4px;"><strong>ต้นทุนเตรียมรถรวม (ตัวอักษร):</strong> (${bahtText(totalPrepCost)})</div>
        </div>
        <table class="totals-table tabular-nums">
          <tr><td>รวมค่าอะไหล่/ชุดแต่ง</td><td class="text-right">${fmtMoney(partsCostSum)}</td></tr>
          <tr><td>ค่าแรง/ค่าซ่อมภายนอก</td><td class="text-right">${fmtMoney(d.externalLaborCost)}</td></tr>
          <tr class="grand-row"><td>รวมต้นทุนเตรียมรถ</td><td class="text-right">${fmtMoney(totalPrepCost)}</td></tr>
        </table>
      </div>
    `
        : ''
    }

    <div class="note-box"><strong>หมายเหตุผลตรวจ QC:</strong> ${escapeHtml(d.qcNote || '-')}</div>

    ${signatureBlock([
      { role: 'เจ้าหน้าที่ตรวจสอบรถ', name: d.createdBy?.fullName },
      { role: 'ฝ่ายสต็อกผู้จ่ายอะไหล่', name: d.issuedParts?.[0]?.issuedBy?.fullName },
      { role: 'ผู้ตรวจ QC', name: d.inspectedBy?.fullName },
    ])}
  `;
}

// 3. ใบสรุปต้นทุนและรับเงิน (Doc 3)
function renderSettlement(d) {
  const v = d.vehicleId || {};
  const c = d.customerId || {};
  const accSum = (d.bundledAccessories || []).reduce((s, a) => s + a.qty * a.unitPrice, 0);
  const netSale = Number(d.vehiclePrice || 0) + accSum - Number(d.discountAmount || 0);
  const netAfterTradeIn = Math.max(0, netSale - Number(d.tradeInValue || 0));
  const paidSum = (d.payments || []).reduce((s, p) => s + Number(p.amount || 0), 0);
  const cs = d.costingSnapshot || null;

  return `
    ${headerBlock({
      title: 'ใบสรุปต้นทุนและการรับเงิน (ใบที่ 3)',
      subtitle: `ประเภทการขาย: ${DOC_TYPE_LABELS[d.saleType] || d.saleType} • สถานะบัญชี: ${statusLabel(d.settlementStatus)}`,
      docNo: d.docNo,
      date: d.createdAt,
    })}

    <div class="info-grid">
      <div class="info-row"><span class="info-label">ชื่อลูกค้า:</span><span class="font-bold">${escapeHtml(c.fullName || '-')}</span></div>
      <div class="info-row"><span class="info-label">เบอร์โทร / บัตร:</span><span class="tabular-nums">${escapeHtml(c.phone || '-')} / ${escapeHtml(c.idCardOrTaxId || '-')}</span></div>
      <div class="info-row"><span class="info-label">รุ่นรถ / สี:</span><span>${escapeHtml(v.brand)} ${escapeHtml(v.modelSnapshot?.modelName || '')} (${escapeHtml(v.color || '-')}) [${DOC_TYPE_LABELS[v.condition] || '-'}]</span></div>
      <div class="info-row"><span class="info-label">VIN / เครื่อง:</span><span class="tabular-nums">${escapeHtml(v.vin || '-')} / ${escapeHtml(v.engineNo || '-')}</span></div>
      ${
        d.saleType === 'FINANCE'
          ? `
        <div class="info-row"><span class="info-label">บริษัทไฟแนนซ์:</span><span>${escapeHtml(d.financeInfo?.financeCompanyId?.name || '-')}</span></div>
        <div class="info-row"><span class="info-label">ยอดจัด / ค่างวด:</span><span class="tabular-nums">จัด ฿${fmtMoney(d.financeInfo?.financeAmount)} • ผ่อน ฿${fmtInt(d.financeInfo?.monthlyPayment)} x ${d.financeInfo?.termMonths} งวด</span></div>
      `
          : ''
      }
    </div>

    <div class="section-title">1. สรุปรายการขายและชุดแต่งพ่วงยอดจัด</div>
    <table class="print-table">
      <thead><tr><th style="width:45px;" class="text-center">ลำดับ</th><th>รายการ</th><th style="width:70px;" class="text-right">จำนวน</th><th style="width:110px;" class="text-right">ราคา/หน่วย</th><th style="width:120px;" class="text-right">จำนวนเงิน</th></tr></thead>
      <tbody>
        <tr>
          <td class="text-center">1</td>
          <td>รถจักรยานยนต์ ${escapeHtml(v.brand)} ${escapeHtml(v.modelSnapshot?.modelName || '')} สี${escapeHtml(v.color || '-')}</td>
          <td class="text-right">1</td>
          <td class="text-right tabular-nums">${fmtMoney(d.vehiclePrice)}</td>
          <td class="text-right tabular-nums">${fmtMoney(d.vehiclePrice)}</td>
        </tr>
        ${(d.bundledAccessories || [])
          .map(
            (a, idx) => `
          <tr>
            <td class="text-center">${idx + 2}</td>
            <td>[ชุดแต่งพ่วงขาย] ${escapeHtml(a.name)}</td>
            <td class="text-right tabular-nums">${fmtInt(a.qty)}</td>
            <td class="text-right tabular-nums">${fmtMoney(a.unitPrice)}</td>
            <td class="text-right tabular-nums">${fmtMoney(a.qty * a.unitPrice)}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>

    <div class="totals-wrap">
      <div class="baht-text-box">
        <div><strong>ของแถม:</strong> ${(d.freebies || []).map((f) => `${f.name} (x${f.qty})`).join(', ') || '-'}</div>
        <div style="margin-top:4px;"><strong>ยอดขายสุทธิ (ตัวอักษร):</strong> (${bahtText(netSale)})</div>
      </div>
      <table class="totals-table tabular-nums">
        <tr><td>ราคารถ + ชุดแต่ง</td><td class="text-right">${fmtMoney(Number(d.vehiclePrice) + accSum)}</td></tr>
        <tr><td>หัก ส่วนลดพิเศษ</td><td class="text-right">-${fmtMoney(d.discountAmount)}</td></tr>
        <tr class="grand-row"><td>ยอดขายสุทธิ</td><td class="text-right">${fmtMoney(netSale)}</td></tr>
        ${
          Number(d.tradeInValue || 0) > 0
            ? `<tr><td>หัก มูลค่ารถตีเทิร์น</td><td class="text-right">-${fmtMoney(d.tradeInValue)}</td></tr>
               <tr><td><strong>คงเหลือหลังหักตีเทิร์น</strong></td><td class="text-right font-bold">${fmtMoney(netAfterTradeIn)}</td></tr>`
            : ''
        }
      </table>
    </div>

    <div class="section-title">2. ประวัติการรับชำระเงินจากลูกค้า (รวมรับแล้ว ${fmtMoney(paidSum)} บาท)</div>
    <table class="print-table">
      <thead><tr><th>วันที่รับเงิน</th><th>ประเภท</th><th>ช่องทาง</th><th>เลขอ้างอิง</th><th class="text-right">จำนวนเงิน (บาท)</th><th>ผู้ตรวจสอบ</th></tr></thead>
      <tbody>
        ${
          (d.payments || []).length
            ? d.payments
                .map(
                  (p) => `
              <tr>
                <td>${fmtDate(p.paidAt, true)}</td>
                <td>${escapeHtml(PAYMENT_TYPE_LABELS[p.type] || p.type)}</td>
                <td>${escapeHtml(PAYMENT_METHOD_LABELS[p.method] || p.method)}</td>
                <td>${escapeHtml(p.referenceNo || '-')}</td>
                <td class="text-right tabular-nums font-bold">${fmtMoney(p.amount)}</td>
                <td>${escapeHtml(p.verifiedBy?.fullName || 'รอตรวจ')}</td>
              </tr>
            `
                )
                .join('')
            : '<tr><td colspan="6" class="text-center">- ยังไม่มีรายการรับเงิน -</td></tr>'
        }
      </tbody>
    </table>

    ${
      cs
        ? `
      <div class="section-title">3. สรุปต้นทุนและกำไรสุทธิรายคัน (สำหรับฝ่ายบัญชีและฝ่ายบริหารเท่านั้น)</div>
      <table class="print-table compact tabular-nums">
        <thead><tr><th class="text-right">ต้นทุนซื้อ</th><th class="text-right">อะไหล่ปรับสภาพ</th><th class="text-right">ค่าแรง/สี</th><th class="text-right">ชุดแต่งพ่วง</th><th class="text-right">ต้นทุนรวม</th><th class="text-right">รายได้สุทธิ</th><th class="text-right">กำไรสุทธิ</th></tr></thead>
        <tbody>
          <tr>
            <td class="text-right">${fmtMoney(cs.purchaseCost)}</td>
            <td class="text-right">${fmtMoney(cs.reconPartsCost)}</td>
            <td class="text-right">${fmtMoney(cs.reconLaborCost)}</td>
            <td class="text-right">${fmtMoney(Number(cs.accessoryCost || 0) + Number(cs.bundledAccessoryCost || 0))}</td>
            <td class="text-right font-bold">${fmtMoney(cs.totalCost)}</td>
            <td class="text-right font-bold">${fmtMoney(cs.totalRevenue)}</td>
            <td class="text-right font-bold" style="background:#ecfdf5;">${fmtMoney(cs.netProfit)}</td>
          </tr>
        </tbody>
      </table>
    `
        : ''
    }

    ${signatureBlock([
      { role: 'ฝ่ายขาย', name: d.salesPersonId?.fullName },
      { role: 'ฝ่ายบัญชีผู้ตรวจสอบ', name: d.verifiedBy?.fullName },
      { role: 'ฝ่ายบริหาร', name: '' },
    ])}
  `;
}

// 4. ใบส่งมอบรถ (Doc 4)
function renderDelivery(d) {
  const v = d.vehicleId || {};
  const c = d.customerId || {};
  const deal = d.salesDealId || {};

  return `
    ${headerBlock({
      title: 'ใบส่งมอบรถจักรยานยนต์',
      subtitle: 'เอกสารหมายเลข 4 (Vehicle Handover & Delivery Release)',
      docNo: d.docNo,
      date: d.deliveryDate,
    })}

    <div class="info-grid">
      <div class="info-row"><span class="info-label">อ้างอิงใบขาย:</span><span class="tabular-nums font-bold">${escapeHtml(deal.docNo || '-')} (${DOC_TYPE_LABELS[deal.saleType] || '-'})</span></div>
      <div class="info-row"><span class="info-label">บริษัทไฟแนนซ์:</span><span>${escapeHtml(deal.financeInfo?.financeCompanyId?.name || 'ชำระเงินสด')}</span></div>
      <div class="info-row"><span class="info-label">ชื่อลูกค้า:</span><span class="font-bold">${escapeHtml(c.fullName || '-')}</span></div>
      <div class="info-row"><span class="info-label">เบอร์โทรศัพท์:</span><span>${escapeHtml(c.phone || '-')}</span></div>
      <div class="info-row"><span class="info-label">ชื่อผู้รับมอบรถ:</span><span class="font-bold">${escapeHtml(d.receiverName)}</span></div>
      <div class="info-row"><span class="info-label">เลขบัตรผู้รับรถ:</span><span class="tabular-nums">${escapeHtml(d.receiverIdCard)}</span></div>
      <div class="info-row"><span class="info-label">ยี่ห้อ / รุ่นรถ:</span><span class="font-bold">${escapeHtml(v.brand)} ${escapeHtml(v.modelSnapshot?.modelName || '')} ${escapeHtml(v.modelSnapshot?.subModel || '')}</span></div>
      <div class="info-row"><span class="info-label">สี / สภาพ / ไมล์:</span><span>${escapeHtml(v.color || '-')} / ${DOC_TYPE_LABELS[v.condition] || '-'} / ${fmtInt(d.deliveryMileage)} กม.</span></div>
      <div class="info-row"><span class="info-label">เลขตัวถัง (VIN):</span><span class="tabular-nums font-bold">${escapeHtml(v.vin || '-')}</span></div>
      <div class="info-row"><span class="info-label">เลขเครื่องยนต์:</span><span class="tabular-nums">${escapeHtml(v.engineNo || '-')}</span></div>
    </div>

    <div class="section-title">รายการตรวจรับมอบตัวรถ อุปกรณ์ และเอกสาร (Handover Checklist)</div>
    <table class="print-table">
      <thead><tr><th style="width:45px;" class="text-center">ลำดับ</th><th style="width:70px;" class="text-center">ตรวจรับ</th><th>รายการส่งมอบ</th><th>หมายเหตุ</th></tr></thead>
      <tbody>
        ${(d.handoverChecklist || [])
          .map(
            (item, i) => `
          <tr>
            <td class="text-center">${i + 1}</td>
            <td class="text-center"><span class="chk-box">${item.checked ? '✓' : '&nbsp;'}</span></td>
            <td>${escapeHtml(item.item)}</td>
            <td>${escapeHtml(item.note || '-')}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>

    ${
      (deal.bundledAccessories || []).length || (deal.freebies || []).length
        ? `
      <div class="section-title">รายการชุดแต่งและของแถมที่ส่งมอบพร้อมรถ</div>
      <div class="note-box">
        <div><strong>ชุดแต่งติดตั้ง:</strong> ${(deal.bundledAccessories || []).map((a) => `${a.name} (x${a.qty})`).join(', ') || '-'}</div>
        <div><strong>ของแถม:</strong> ${(deal.freebies || []).map((f) => `${f.name} (x${f.qty})`).join(', ') || '-'}</div>
      </div>
    `
        : ''
    }

    <div class="note-box" style="margin-top:10px;">
      ข้าพเจ้าผู้รับมอบรถได้ตรวจเช็กสภาพตัวรถ เลขตัวถัง เลขเครื่องยนต์ อุปกรณ์มาตรฐาน ชุดแต่ง ของแถม และเอกสารประกอบเรียบร้อยแล้ว อยู่ในสภาพสมบูรณ์ถูกต้องทุกประการ จึงลงลายมือชื่อไว้เป็นหลักฐาน
      ${d.note ? `<div style="margin-top:4px;"><strong>หมายเหตุเพิ่มเติม:</strong> ${escapeHtml(d.note)}</div>` : ''}
    </div>

    ${signatureBlock([
      { role: 'ลูกค้าผู้รับรถ', name: d.receiverName },
      { role: 'ฝ่ายขายผู้ส่งมอบ', name: d.deliveredBy?.fullName },
      { role: 'เจ้าหน้าที่ QC ปล่อยรถ', name: d.qcReleasedBy?.fullName },
    ])}
  `;
}

// 5. ใบกำกับภาษี / ใบเสร็จรับเงิน (Tax Invoice / Receipt)
function renderTaxInvoice(d) {
  return `
    ${d.status === 'VOID' ? '<div class="void-stamp">VOID / ยกเลิก</div>' : ''}
    ${headerBlock({
      title: d.vatMode === 'NO_VAT' ? 'ใบเสร็จรับเงิน (RECEIPT)' : 'ใบกำกับภาษี / ใบเสร็จรับเงิน',
      subtitle: d.vatMode === 'NO_VAT' ? 'เอกสารรับเงิน' : 'TAX INVOICE / RECEIPT',
      docNo: d.docNo,
      date: d.issueDate,
      showCopy: true,
    })}

    <div class="info-grid">
      <div class="info-row"><span class="info-label">นามลูกค้า:</span><span class="font-bold">${escapeHtml(d.partyName)}</span></div>
      <div class="info-row"><span class="info-label">เลขผู้เสียภาษี:</span><span class="tabular-nums">${escapeHtml(d.partyTaxId || '-')}</span></div>
      <div class="info-row"><span class="info-label">ที่อยู่:</span><span>${escapeHtml(d.partyAddress || '-')}</span></div>
      <div class="info-row"><span class="info-label">เบอร์โทร / อ้างอิง:</span><span>${escapeHtml(d.partyPhone || '-')} ${d.refDocNo ? '• ' + escapeHtml(d.refDocNo) : ''}</span></div>
      <div class="info-row"><span class="info-label">ช่องทางชำระเงิน:</span><span>${escapeHtml(PAYMENT_METHOD_LABELS[d.paymentMethod] || d.paymentMethod || '-')}</span></div>
      <div class="info-row"><span class="info-label">โหมดภาษีมูลค่าเพิ่ม:</span><span>${escapeHtml(DOC_TYPE_LABELS[d.vatMode] || d.vatMode)}</span></div>
    </div>

    <table class="print-table">
      <thead>
        <tr>
          <th style="width:45px;" class="text-center">ลำดับ</th>
          <th>รายการสินค้า / บริการ</th>
          <th style="width:70px;" class="text-right">จำนวน</th>
          <th style="width:110px;" class="text-right">ราคา/หน่วย</th>
          <th style="width:120px;" class="text-right">จำนวนเงิน (บาท)</th>
        </tr>
      </thead>
      <tbody>
        ${(d.items || [])
          .map(
            (item, i) => `
          <tr>
            <td class="text-center">${i + 1}</td>
            <td>${escapeHtml(item.description)}</td>
            <td class="text-right tabular-nums">${fmtInt(item.qty)}</td>
            <td class="text-right tabular-nums">${fmtMoney(item.unitPrice)}</td>
            <td class="text-right tabular-nums">${fmtMoney(item.amount)}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>

    <div class="totals-wrap">
      <div class="baht-text-box">
        <div><strong>จำนวนเงินรวมสุทธิ (ตัวอักษร):</strong></div>
        <div class="font-bold" style="font-size:14px; margin-top:3px;">(${bahtText(d.grandTotal)})</div>
        ${d.note ? `<div style="margin-top:6px; font-size:11.5px; color:#475569;">หมายเหตุ: ${escapeHtml(d.note)}</div>` : ''}
        ${d.status === 'VOID' ? `<div style="margin-top:4px; color:#be123c; font-weight:700;">เหตุผล VOID: ${escapeHtml(d.voidReason)}</div>` : ''}
      </div>
      <table class="totals-table tabular-nums">
        <tr><td>มูลค่าสินค้า/บริการก่อนภาษี</td><td class="text-right">${fmtMoney(d.subtotal)}</td></tr>
        <tr><td>ภาษีมูลค่าเพิ่ม (VAT 7%)</td><td class="text-right">${fmtMoney(d.vatAmount)}</td></tr>
        <tr class="grand-row"><td>จำนวนเงินรวมทั้งสิ้น</td><td class="text-right">${fmtMoney(d.grandTotal)}</td></tr>
      </table>
    </div>

    ${signatureBlock([
      { role: 'ผู้จ่ายเงิน / ลูกค้า', name: '' },
      { role: 'ผู้รับเงิน', name: d.issuedBy?.fullName },
      { role: 'ผู้มีอำนาจลงนาม', name: '' },
    ])}
  `;
}

// 6. ใบสำคัญจ่าย (Payment Voucher)
function renderPaymentVoucher(d) {
  return `
    ${d.status === 'VOID' ? '<div class="void-stamp">VOID / ยกเลิก</div>' : ''}
    ${headerBlock({
      title: 'ใบสำคัญจ่าย (PAYMENT VOUCHER)',
      subtitle: 'เอกสารบันทึกการจ่ายเงินออกจากโชว์รูม',
      docNo: d.docNo,
      date: d.issueDate,
    })}

    <div class="info-grid">
      <div class="info-row"><span class="info-label">จ่ายให้แก่ (ผู้รับเงิน):</span><span class="font-bold">${escapeHtml(d.partyName)}</span></div>
      <div class="info-row"><span class="info-label">เลขบัตร / ผู้เสียภาษี:</span><span class="tabular-nums">${escapeHtml(d.partyTaxId || '-')}</span></div>
      <div class="info-row"><span class="info-label">ที่อยู่ / เบอร์โทร:</span><span>${escapeHtml(d.partyAddress || '-')} ${d.partyPhone ? '(' + escapeHtml(d.partyPhone) + ')' : ''}</span></div>
      <div class="info-row"><span class="info-label">ช่องทางการจ่ายเงิน:</span><span>${escapeHtml(PAYMENT_METHOD_LABELS[d.paymentMethod] || d.paymentMethod || '-')}</span></div>
      <div class="info-row"><span class="info-label">เอกสารอ้างอิง:</span><span class="tabular-nums">${escapeHtml(d.refDocNo || '-')}</span></div>
      <div class="info-row"><span class="info-label">สถานะการจ่าย:</span><span class="font-bold">${escapeHtml(statusLabel(d.status))}</span></div>
    </div>

    <table class="print-table">
      <thead>
        <tr><th style="width:45px;" class="text-center">ลำดับ</th><th>รายการที่จ่ายชำระ</th><th style="width:70px;" class="text-right">จำนวน</th><th style="width:120px;" class="text-right">จำนวนเงิน (บาท)</th></tr>
      </thead>
      <tbody>
        ${(d.items || [])
          .map(
            (item, i) => `
          <tr>
            <td class="text-center">${i + 1}</td>
            <td>${escapeHtml(item.description)}</td>
            <td class="text-right tabular-nums">${fmtInt(item.qty)}</td>
            <td class="text-right tabular-nums">${fmtMoney(item.amount)}</td>
          </tr>
        `
          )
          .join('')}
      </tbody>
    </table>

    <div class="totals-wrap">
      <div class="baht-text-box">
        <div><strong>จำนวนเงินที่จ่ายทั้งสิ้น (ตัวอักษร):</strong></div>
        <div class="font-bold" style="font-size:14px; margin-top:3px;">(${bahtText(d.grandTotal)})</div>
        ${d.note ? `<div style="margin-top:6px; font-size:11.5px;">หมายเหตุ: ${escapeHtml(d.note)}</div>` : ''}
        ${d.status === 'VOID' ? `<div style="margin-top:4px; color:#be123c; font-weight:700;">เหตุผล VOID: ${escapeHtml(d.voidReason)}</div>` : ''}
      </div>
      <table class="totals-table tabular-nums">
        <tr><td>มูลค่าก่อนภาษี</td><td class="text-right">${fmtMoney(d.subtotal)}</td></tr>
        <tr><td>ภาษีมูลค่าเพิ่ม</td><td class="text-right">${fmtMoney(d.vatAmount)}</td></tr>
        <tr class="grand-row"><td>ยอดจ่ายสุทธิ</td><td class="text-right">${fmtMoney(d.grandTotal)}</td></tr>
      </table>
    </div>

    ${signatureBlock([
      { role: 'ผู้จัดทำ', name: d.issuedBy?.fullName },
      { role: 'ผู้รับเงิน', name: d.partyName },
      { role: 'ผู้อนุมัติจ่าย', name: '' },
    ])}
  `;
}

// 7. ใบงานศูนย์บริการ (Job Card: ซ่อม / แต่ง / เคลม)
function renderServiceJob(j) {
  const c = j.customerId || {};
  const v = j.vehicleInfo || {};
  return `
    ${headerBlock({
      title: `ใบงานศูนย์บริการ (${DOC_TYPE_LABELS[j.jobType] || j.jobType})`,
      subtitle: j.jobType === 'CLAIM' ? `งานเคลม: ${CLAIM_CATEGORY_LABELS[j.claimCategory] || j.claimCategory} ${j.claimReferenceNo ? '(' + j.claimReferenceNo + ')' : ''}` : 'SERVICE JOB CARD',
      docNo: j.jobNo,
      date: j.createdAt,
    })}

    <div class="info-grid">
      <div class="info-row"><span class="info-label">ชื่อลูกค้า:</span><span class="font-bold">${escapeHtml(c.fullName || '-')}</span></div>
      <div class="info-row"><span class="info-label">เบอร์โทรศัพท์:</span><span>${escapeHtml(c.phone || '-')}</span></div>
      <div class="info-row"><span class="info-label">ยี่ห้อ / รุ่นรถ:</span><span class="font-bold">${escapeHtml(v.brand || '-')} ${escapeHtml(v.model || '-')}</span></div>
      <div class="info-row"><span class="info-label">ทะเบียน / เลขไมล์:</span><span>${escapeHtml(v.licensePlate || '-')} / ${fmtInt(v.mileage)} กม.</span></div>
      <div class="info-row"><span class="info-label">เลขตัวถัง (VIN):</span><span class="tabular-nums">${escapeHtml(v.vin || '-')}</span></div>
      <div class="info-row"><span class="info-label">สถานะใบงาน:</span><span class="font-bold">${escapeHtml(statusLabel(j.status))}</span></div>
    </div>

    <div class="note-box" style="margin-bottom:10px;">
      <div><strong>อาการแจ้งซ่อม / ความต้องการของลูกค้า:</strong> ${escapeHtml(j.symptomOrRequest)}</div>
      <div style="margin-top:4px;"><strong>บันทึกการตรวจวิเคราะห์ของช่าง / QC:</strong> ${escapeHtml(j.mechanicNote || '-')} ${j.qcNote ? ' | QC: ' + escapeHtml(j.qcNote) : ''}</div>
    </div>

    <div class="section-title">รายการอะไหล่ ชุดแต่ง และค่าบริการ</div>
    <table class="print-table">
      <thead>
        <tr><th style="width:45px;" class="text-center">ลำดับ</th><th>รายการอะไหล่ / ค่าบริการ</th><th style="width:70px;" class="text-right">จำนวน</th><th style="width:110px;" class="text-right">ราคา/หน่วย</th><th style="width:120px;" class="text-right">จำนวนเงิน</th></tr>
      </thead>
      <tbody>
        ${(j.issuedParts || [])
          .map(
            (p, idx) => `
          <tr>
            <td class="text-center">${idx + 1}</td>
            <td>[อะไหล่] ${escapeHtml(p.sku ? p.sku + ' - ' : '')}${escapeHtml(p.name)}</td>
            <td class="text-right tabular-nums">${fmtInt(p.qty)}</td>
            <td class="text-right tabular-nums">${fmtMoney(p.unitPrice)}</td>
            <td class="text-right tabular-nums">${fmtMoney(p.qty * p.unitPrice)}</td>
          </tr>
        `
          )
          .join('')}
        ${(j.laborItems || [])
          .map(
            (l, idx) => `
          <tr>
            <td class="text-center">${(j.issuedParts || []).length + idx + 1}</td>
            <td>[ค่าบริการ] ${escapeHtml(l.description)}</td>
            <td class="text-right">1</td>
            <td class="text-right tabular-nums">${fmtMoney(l.amount)}</td>
            <td class="text-right tabular-nums">${fmtMoney(l.amount)}</td>
          </tr>
        `
          )
          .join('')}
        ${
          !(j.issuedParts || []).length && !(j.laborItems || []).length
            ? '<tr><td colspan="5" class="text-center">- ยังไม่มีรายการอะไหล่หรือค่าบริการ -</td></tr>'
            : ''
        }
      </tbody>
    </table>

    <div class="totals-wrap">
      <div class="baht-text-box">
        <div><strong>ยอดค่าใช้จ่ายรวม (ตัวอักษร):</strong></div>
        <div class="font-bold" style="font-size:14px; margin-top:3px;">(${bahtText(j.totalAmount)})</div>
      </div>
      <table class="totals-table tabular-nums">
        <tr><td>รวมค่าอะไหล่/ชุดแต่ง</td><td class="text-right">${fmtMoney(j.totalPartsAmount)}</td></tr>
        <tr><td>รวมค่าแรง/ค่าบริการ</td><td class="text-right">${fmtMoney(j.totalLaborAmount)}</td></tr>
        <tr class="grand-row"><td>รวมเป็นเงินทั้งสิ้น</td><td class="text-right">${fmtMoney(j.totalAmount)}</td></tr>
      </table>
    </div>

    ${signatureBlock([
      { role: 'ลูกค้า / ผู้ส่งซ่อม', name: c.fullName },
      { role: 'ผู้รับรถ / เปิดใบงาน', name: j.createdBy?.fullName },
      { role: 'ช่างผู้ตรวจ QC', name: j.qcBy?.fullName },
    ])}
  `;
}

function renderSheet() {
  const sheet = document.getElementById('print-sheet');
  switch (docType) {
    case 'APPRAISAL':
      sheet.innerHTML = renderAppraisal(currentData);
      break;
    case 'PREP':
      sheet.innerHTML = renderPrep(currentData);
      break;
    case 'SETTLEMENT':
      sheet.innerHTML = renderSettlement(currentData);
      break;
    case 'DELIVERY':
      sheet.innerHTML = renderDelivery(currentData);
      break;
    case 'TAX_INVOICE':
      sheet.innerHTML = renderTaxInvoice(currentData);
      break;
    case 'PAYMENT_VOUCHER':
      sheet.innerHTML = renderPaymentVoucher(currentData);
      break;
    case 'SERVICE_JOB':
      sheet.innerHTML = renderServiceJob(currentData);
      break;
    default:
      sheet.innerHTML = '<div style="padding:40px; text-align:center; color:#be123c;">ประเภทเอกสารพิมพ์ไม่ถูกต้อง</div>';
  }
}

async function init() {
  document.getElementById('btn-print-now').onclick = () => window.print();
  document.getElementById('btn-close-tab').onclick = () => window.close();

  if (docType === 'TAX_INVOICE') {
    const wrap = document.getElementById('copy-toggle-wrap');
    wrap.style.display = 'inline-block';
    document.querySelectorAll('input[name="copyMode"]').forEach((r) => {
      if (r.value === copyMode) r.checked = true;
      r.onchange = () => {
        copyMode = r.value;
        renderSheet();
      };
    });
  }

  const endpointMap = {
    APPRAISAL: `/api/purchases/${docId}`,
    PREP: `/api/preps/${docId}`,
    SETTLEMENT: `/api/sales/${docId}`,
    DELIVERY: `/api/deliveries/${docId}`,
    TAX_INVOICE: `/api/accounting/${docId}`,
    PAYMENT_VOUCHER: `/api/accounting/${docId}`,
    SERVICE_JOB: `/api/service-jobs/${docId}`,
  };

  if (!endpointMap[docType] || !docId) {
    document.getElementById('print-sheet').innerHTML =
      '<div style="padding:40px; text-align:center; color:#be123c;">ไม่พบพารามิเตอร์เอกสารที่ต้องการพิมพ์</div>';
    return;
  }

  try {
    const [settingsRes, docRes] = await Promise.all([
      api.get('/api/settings'),
      api.get(endpointMap[docType]),
    ]);
    shop = settingsRes.data.shopProfile || {};
    currentData = docRes.data;
    document.title = `${currentData.docNo || currentData.jobNo || docType} — พิมพ์ A4 BW MOTOR`;
    document.getElementById('toolbar-title').textContent = `เอกสารพิมพ์ A4: ${
      currentData.docNo || currentData.jobNo || ''
    }`;
    renderSheet();
  } catch (err) {
    document.getElementById('print-sheet').innerHTML = `
      <div style="padding:40px; text-align:center; color:#be123c;">
        <strong>ไม่สามารถโหลดเอกสารได้</strong><br/>${escapeHtml(err.message)}
      </div>
    `;
  }
}

init();
