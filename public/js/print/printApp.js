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
  PART_REQ_STATUS_LABELS,
  PART_REQ_REF_LABELS,
} from '../utils/format.js';
import { parseThaiAddress, calcAgeFromIso } from '../utils/smartcard.js';
import {
  renderJournalEntryPrint,
  renderPnlPrint,
  renderBalanceSheetPrint,
  renderExecutiveReportPrint,
} from './printFinancial.js';

const params = new URLSearchParams(window.location.search);
const docType = (params.get('type') || '').toUpperCase();
const docId = params.get('id') || '';
const sourceType = (params.get('source') || '').toUpperCase();
let copyMode = params.get('copy') === '1' ? 'COPY' : 'ORIGINAL';
let autoFillEnabled = Boolean(docId && sourceType);
let openTransferMode = params.get('openTransfer') === '1';
let contractTwoCopies = params.get('copies') === '2';

let shop = null;
let currentData = null;
let transferFormData = null;

function headerBlock({ title, subtitle, docNo, date, showCopy = false }) {
  return `
    <div class="doc-header">
      <div class="shop-brand-wrap">
        <img src="/img/bw-motor-logo.png" alt="BW MOTOR" class="shop-logo" />
        <div>
          <h1 class="shop-brand">${escapeHtml(shop.shopName || 'BW MOTOR')}</h1>
          <div class="shop-meta">
            <div>${escapeHtml(shop.branchName || 'สำนักงานใหญ่')} • โทร. ${escapeHtml(shop.phone || '-')}</div>
            <div>${escapeHtml(shop.address || '')}</div>
            <div>เลขประจำตัวผู้เสียภาษีอากร: <strong class="tabular-nums">${escapeHtml(shop.taxId || '-')}</strong></div>
          </div>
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
      ${
        (d.externalLaborItems || []).length
          ? `
        <div class="section-title">3. รายการค่าแรง / ค่าซ่อมภายนอก</div>
        <table class="print-table compact">
          <thead>
            <tr>
              <th style="width:45px;" class="text-center">ลำดับ</th>
              <th>รายละเอียดค่าแรง / ค่าซ่อมภายนอก</th>
              <th style="width:120px;">ผู้บันทึก</th>
              <th style="width:110px;" class="text-right">จำนวนเงิน (บาท)</th>
            </tr>
          </thead>
          <tbody>
            ${d.externalLaborItems
              .map(
                (item, i) => `
              <tr>
                <td class="text-center">${i + 1}</td>
                <td>${escapeHtml(item.description)}</td>
                <td>${escapeHtml(item.recordedBy?.fullName || '-')}</td>
                <td class="text-right tabular-nums">${fmtMoney(item.amount)}</td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      `
          : ''
      }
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

// 6.1 ใบลดหนี้ (Credit Note / Tax Credit Note)
function renderCreditNote(d) {
  return `
    ${d.status === 'VOID' ? '<div class="void-stamp">VOID / ยกเลิก</div>' : ''}
    ${headerBlock({
      title: d.vatMode === 'NO_VAT' ? 'ใบลดหนี้ (CREDIT NOTE)' : 'ใบลดหนี้ / ใบกำกับภาษี',
      subtitle: 'CREDIT NOTE / TAX INVOICE',
      docNo: d.docNo,
      date: d.issueDate,
      showCopy: true,
    })}

    <div class="info-grid">
      <div class="info-row"><span class="info-label">นามลูกค้า:</span><span class="font-bold">${escapeHtml(d.partyName)}</span></div>
      <div class="info-row"><span class="info-label">เลขผู้เสียภาษี:</span><span class="tabular-nums">${escapeHtml(d.partyTaxId || '-')}</span></div>
      <div class="info-row"><span class="info-label">ที่อยู่:</span><span>${escapeHtml(d.partyAddress || '-')}</span></div>
      <div class="info-row"><span class="info-label">เบอร์โทร:</span><span>${escapeHtml(d.partyPhone || '-')}</span></div>
      <div class="info-row"><span class="info-label">อ้างอิงใบกำกับเดิม:</span><span class="tabular-nums font-bold">${escapeHtml(d.refDocNo || '-')}</span></div>
      <div class="info-row"><span class="info-label">โหมดภาษีมูลค่าเพิ่ม:</span><span>${escapeHtml(DOC_TYPE_LABELS[d.vatMode] || d.vatMode)}</span></div>
    </div>

    <table class="print-table">
      <thead>
        <tr>
          <th style="width:45px;" class="text-center">ลำดับ</th>
          <th>รายการที่ลดหนี้ / เหตุผล</th>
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
        <div><strong>จำนวนเงินลดหนี้สุทธิ (ตัวอักษร):</strong></div>
        <div class="font-bold" style="font-size:14px; margin-top:3px;">(${bahtText(d.grandTotal)})</div>
        ${d.note ? `<div style="margin-top:6px; font-size:11.5px; color:#475569;">สาเหตุ/หมายเหตุ: ${escapeHtml(d.note)}</div>` : ''}
        ${d.status === 'VOID' ? `<div style="margin-top:4px; color:#be123c; font-weight:700;">เหตุผล VOID: ${escapeHtml(d.voidReason)}</div>` : ''}
      </div>
      <table class="totals-table tabular-nums">
        <tr><td>มูลค่าลดหนี้ก่อนภาษี</td><td class="text-right">${fmtMoney(d.subtotal)}</td></tr>
        <tr><td>ภาษีมูลค่าเพิ่ม (VAT 7%)</td><td class="text-right">${fmtMoney(d.vatAmount)}</td></tr>
        <tr class="grand-row"><td>ยอดลดหนี้รวมทั้งสิ้น</td><td class="text-right">${fmtMoney(d.grandTotal)}</td></tr>
      </table>
    </div>

    ${signatureBlock([
      { role: 'ผู้รับใบลดหนี้ / ลูกค้า', name: '' },
      { role: 'ผู้ออกเอกสาร', name: d.issuedBy?.fullName },
      { role: 'ผู้มีอำนาจลงนาม', name: '' },
    ])}
  `;
}

// 6.2 ใบแจ้งหนี้/ใบตั้งลูกหนี้-เจ้าหนี้ (AR_FINANCE / AP_SUPPLIER / AR_CLAIM)
function renderAccountingStatement(d) {
  const titleMap = {
    AR_FINANCE: ['ใบตั้งลูกหนี้ไฟแนนซ์ / ใบแจ้งเบิก', 'ACCOUNTS RECEIVABLE — FINANCE'],
    AR_CLAIM: ['ใบตั้งลูกหนี้งานเคลม', 'ACCOUNTS RECEIVABLE — CLAIM'],
    AP_SUPPLIER: ['ใบตั้งเจ้าหนี้คู่ค้า / ใบรับวางบิล', 'ACCOUNTS PAYABLE — SUPPLIER'],
  };
  const [title, subtitle] = titleMap[d.docType] || [DOC_TYPE_LABELS[d.docType] || 'เอกสารทางบัญชี', 'ACCOUNTING DOCUMENT'];
  const activePayments = (d.payments || []).filter((p) => !p.isVoided);
  const remaining = Math.max(0, Number(d.grandTotal || 0) - Number(d.paidAmount || 0));
  const isPayable = d.docType === 'AP_SUPPLIER';

  return `
    ${d.status === 'VOID' ? '<div class="void-stamp">VOID / ยกเลิก</div>' : ''}
    ${headerBlock({
      title,
      subtitle,
      docNo: d.docNo,
      date: d.issueDate,
    })}

    <div class="info-grid">
      <div class="info-row"><span class="info-label">${isPayable ? 'เจ้าหนี้ / คู่ค้า:' : 'ลูกหนี้ / ผู้จ่าย:'}</span><span class="font-bold">${escapeHtml(d.partyName)}</span></div>
      <div class="info-row"><span class="info-label">เลขผู้เสียภาษี / บัตร:</span><span class="tabular-nums">${escapeHtml(d.partyTaxId || '-')}</span></div>
      <div class="info-row"><span class="info-label">ที่อยู่:</span><span>${escapeHtml(d.partyAddress || '-')}</span></div>
      <div class="info-row"><span class="info-label">เบอร์โทร / ติดต่อ:</span><span>${escapeHtml(d.partyPhone || '-')}</span></div>
      <div class="info-row"><span class="info-label">เอกสารอ้างอิง:</span><span class="tabular-nums">${escapeHtml(d.refDocNo || '-')}</span></div>
      <div class="info-row"><span class="info-label">ครบกำหนด / สถานะ:</span><span>${d.dueDate ? fmtDate(d.dueDate) : '-'} • <strong>${escapeHtml(statusLabel(d.status))}</strong></span></div>
    </div>

    <table class="print-table">
      <thead>
        <tr>
          <th style="width:45px;" class="text-center">ลำดับ</th>
          <th>รายละเอียดรายการ</th>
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
        <div><strong>จำนวนเงินรวมทั้งสิ้น (ตัวอักษร):</strong> (${bahtText(d.grandTotal)})</div>
        ${d.note ? `<div style="margin-top:6px; font-size:11.5px; color:#475569;">หมายเหตุ: ${escapeHtml(d.note)}</div>` : ''}
        ${d.status === 'VOID' ? `<div style="margin-top:4px; color:#be123c; font-weight:700;">เหตุผล VOID: ${escapeHtml(d.voidReason)}</div>` : ''}
      </div>
      <table class="totals-table tabular-nums">
        <tr><td>มูลค่าก่อนภาษี (${escapeHtml(DOC_TYPE_LABELS[d.vatMode] || d.vatMode)})</td><td class="text-right">${fmtMoney(d.subtotal)}</td></tr>
        <tr><td>ภาษีมูลค่าเพิ่ม</td><td class="text-right">${fmtMoney(d.vatAmount)}</td></tr>
        <tr class="grand-row"><td>ยอดรวมสุทธิ</td><td class="text-right">${fmtMoney(d.grandTotal)}</td></tr>
        <tr><td>${isPayable ? 'จ่ายชำระแล้ว' : 'รับชำระแล้ว'}</td><td class="text-right">${fmtMoney(d.paidAmount)}</td></tr>
        <tr><td><strong>${isPayable ? 'ยอดค้างจ่ายคงเหลือ' : 'ยอดค้างรับคงเหลือ'}</strong></td><td class="text-right font-bold">${fmtMoney(remaining)}</td></tr>
      </table>
    </div>

    ${
      activePayments.length
        ? `
      <div class="section-title">ประวัติการ${isPayable ? 'จ่ายชำระ' : 'รับชำระ'} (${activePayments.length} งวด)</div>
      <table class="print-table compact">
        <thead><tr><th>วันที่</th><th>ช่องทาง</th><th>เลขอ้างอิง / PV</th><th>หมายเหตุ</th><th class="text-right">จำนวนเงิน (บาท)</th></tr></thead>
        <tbody>
          ${activePayments
            .map(
              (p) => `
            <tr>
              <td>${fmtDate(p.paidAt, true)}</td>
              <td>${escapeHtml(PAYMENT_METHOD_LABELS[p.method] || p.method)}</td>
              <td class="tabular-nums">${escapeHtml([p.referenceNo, p.linkedPvDocNo].filter(Boolean).join(' • ') || '-')}</td>
              <td>${escapeHtml(p.note || '-')}</td>
              <td class="text-right tabular-nums font-bold">${fmtMoney(p.amount)}</td>
            </tr>
          `
            )
            .join('')}
        </tbody>
      </table>
    `
        : ''
    }

    ${signatureBlock([
      { role: 'ผู้จัดทำเอกสาร', name: d.issuedBy?.fullName },
      { role: 'ฝ่ายบัญชีผู้ตรวจสอบ', name: '' },
      { role: 'ผู้มีอำนาจอนุมัติ', name: '' },
    ])}
  `;
}

// 6.3 รายงานภาษีขายประจำเดือน (ภ.พ.30)
function formatThaiMonthLabel(monthStr) {
  const [y, m] = String(monthStr || '').split('-').map(Number);
  const months = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  if (!y || !m || m < 1 || m > 12) return monthStr || '-';
  return `${months[m - 1]} พ.ศ. ${y + 543}`;
}

function renderVatReport(data) {
  const { month, rows = [], summary = {} } = data || {};
  return `
    ${headerBlock({
      title: 'รายงานภาษีขาย (ภ.พ.30)',
      subtitle: `เดือนภาษี ${formatThaiMonthLabel(month)}`,
      docNo: `VAT-${month || ''}`,
      date: new Date().toISOString(),
    })}

    <div class="info-grid">
      <div class="info-row"><span class="info-label">จำนวนใบกำกับภาษี:</span><span class="tabular-nums font-bold">${fmtInt(summary.invoiceCount)} ฉบับ</span></div>
      <div class="info-row"><span class="info-label">ใบลดหนี้ / ยกเลิก (VOID):</span><span class="tabular-nums">${fmtInt(summary.creditNoteCount)} / ${fmtInt(summary.voidCount)} ฉบับ</span></div>
      <div class="info-row"><span class="info-label">มูลค่าสินค้า/บริการสุทธิ:</span><span class="tabular-nums font-bold">${fmtMoney(summary.netSubtotal)} บาท</span></div>
      <div class="info-row"><span class="info-label">ภาษีขายสุทธิที่ต้องนำส่ง:</span><span class="tabular-nums font-bold" style="color:#1d4ed8;">${fmtMoney(summary.netVat)} บาท</span></div>
    </div>

    <table class="print-table compact">
      <thead>
        <tr>
          <th style="width:32px;" class="text-center">ที่</th>
          <th style="width:74px;">วันที่</th>
          <th style="width:102px;">เลขที่ใบกำกับ</th>
          <th>ชื่อผู้ซื้อสินค้า / ผู้รับบริการ</th>
          <th style="width:92px;">เลขผู้เสียภาษี</th>
          <th style="width:82px;" class="text-right">มูลค่าสินค้า</th>
          <th style="width:72px;" class="text-right">VAT 7%</th>
          <th style="width:86px;" class="text-right">รวมทั้งสิ้น</th>
        </tr>
      </thead>
      <tbody>
        ${
          rows.length
            ? rows
                .map(
                  (r, idx) => `
          <tr style="${r.isVoid ? 'color:#64748b; text-decoration:line-through; background:#fff1f2;' : r.isCreditNote ? 'color:#b45309;' : ''}">
            <td class="text-center tabular-nums">${idx + 1}</td>
            <td class="tabular-nums">${fmtDate(r.issueDate)}</td>
            <td class="tabular-nums font-bold">${escapeHtml(r.docNo)}</td>
            <td>${escapeHtml(r.partyName)}${r.isVoid ? ' <strong>[ยกเลิก VOID]</strong>' : r.isCreditNote ? ' [ลดหนี้]' : ''}</td>
            <td class="tabular-nums">${escapeHtml(r.partyTaxId || '-')}</td>
            <td class="text-right tabular-nums">${fmtMoney(r.subtotal)}</td>
            <td class="text-right tabular-nums">${fmtMoney(r.vatAmount)}</td>
            <td class="text-right tabular-nums font-bold">${fmtMoney(r.grandTotal)}</td>
          </tr>
        `
                )
                .join('')
            : '<tr><td colspan="8" class="text-center">- ไม่พบรายการใบกำกับภาษีในเดือนที่เลือก -</td></tr>'
        }
      </tbody>
      <tfoot>
        <tr style="background:#f1f5f9; font-weight:700;">
          <td colspan="5" class="text-right">รวมสุทธิเดือนภาษี ${formatThaiMonthLabel(month)}</td>
          <td class="text-right tabular-nums">${fmtMoney(summary.netSubtotal)}</td>
          <td class="text-right tabular-nums">${fmtMoney(summary.netVat)}</td>
          <td class="text-right tabular-nums">${fmtMoney(summary.netGrandTotal)}</td>
        </tr>
      </tfoot>
    </table>

    <div class="note-box" style="margin-top:8px;">
      <strong>ภาษีขายสุทธิ (ตัวอักษร):</strong> (${bahtText(summary.netVat || 0)})
      ${summary.usedMarginCount > 0 ? ` • หมายเหตุ: รวมรายการรถมือ 2 คิด VAT จากส่วนต่าง ${fmtInt(summary.usedMarginCount)} ฉบับ (VAT ${fmtMoney(summary.usedMarginVat)} บาท)` : ''}
    </div>

    ${signatureBlock([
      { role: 'ผู้จัดทำรายงานภาษี', name: '' },
      { role: 'หัวหน้าบัญชีผู้ตรวจสอบ', name: '' },
      { role: 'กรรมการ / ผู้มีอำนาจลงนาม', name: '' },
    ])}
  `;
}

// 6.4 ใบสรุปกระทบยอดรับ-จ่ายประจำวัน (Daily Reconciliation)
function renderDailyRecon(r) {
  const methods = Object.entries(PAYMENT_METHOD_LABELS);
  const fmtTimeOnly = (val) => {
    if (!val) return '-';
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? '-' : d.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  };
  return `
    ${headerBlock({
      title: 'ใบสรุปกระทบยอดรับ-จ่ายประจำวัน',
      subtitle: 'DAILY CASH & BANK RECONCILIATION',
      docNo: `RECON-${r.date || ''}`,
      date: `${r.date}T12:00:00+07:00`,
    })}

    <div class="info-grid">
      <div class="info-row"><span class="info-label">รายรับรวมทั้งหมด:</span><span class="tabular-nums font-bold" style="color:#047857;">+${fmtMoney(r.totalIn)} บาท (${fmtInt(r.inflows?.length)} รายการ)</span></div>
      <div class="info-row"><span class="info-label">รายจ่ายรวมทั้งหมด:</span><span class="tabular-nums font-bold" style="color:#be123c;">-${fmtMoney(r.totalOut)} บาท (${fmtInt(r.outflows?.length)} รายการ)</span></div>
      <div class="info-row"><span class="info-label">กระแสเงินสดสุทธิ:</span><span class="tabular-nums font-bold" style="color:#1d4ed8;">${fmtMoney(r.netCashflow)} บาท</span></div>
      <div class="info-row"><span class="info-label">ยอดสุทธิ (ตัวอักษร):</span><span>(${bahtText(r.netCashflow || 0)})</span></div>
    </div>

    <div class="section-title">1. สรุปยอดแยกตามช่องทางรับ-จ่าย</div>
    <table class="print-table compact tabular-nums">
      <thead><tr><th>ช่องทางชำระเงิน</th><th class="text-right">รายรับ (+)</th><th class="text-right">รายจ่าย (-)</th><th class="text-right">ยอดสุทธิคงเหลือ</th></tr></thead>
      <tbody>
        ${methods
          .map(
            ([k, lbl]) => `
          <tr>
            <td>${escapeHtml(lbl)}</td>
            <td class="text-right">${fmtMoney(r.byMethodIn?.[k] || 0)}</td>
            <td class="text-right">${fmtMoney(r.byMethodOut?.[k] || 0)}</td>
            <td class="text-right font-bold">${fmtMoney(r.byMethodNet?.[k] ?? (Number(r.byMethodIn?.[k] || 0) - Number(r.byMethodOut?.[k] || 0)))}</td>
          </tr>
        `
          )
          .join('')}
        <tr style="background:#f1f5f9; font-weight:700;">
          <td>รวมทุกช่องทาง</td>
          <td class="text-right">${fmtMoney(r.totalIn)}</td>
          <td class="text-right">${fmtMoney(r.totalOut)}</td>
          <td class="text-right">${fmtMoney(r.netCashflow)}</td>
        </tr>
      </tbody>
    </table>

    <div class="section-title">2. รายละเอียดรายการรับเงินเข้า (${fmtInt(r.inflows?.length)} รายการ)</div>
    <table class="print-table compact">
      <thead><tr><th style="width:48px;">เวลา</th><th style="width:105px;">เลขเอกสาร</th><th>ผู้จ่าย / ลูกค้า</th><th style="width:95px;">ช่องทาง</th><th style="width:95px;" class="text-right">จำนวนเงิน</th></tr></thead>
      <tbody>
        ${
          (r.inflows || []).length
            ? r.inflows
                .map(
                  (i) => `<tr><td class="tabular-nums">${fmtTimeOnly(i.paidAt)}</td><td class="tabular-nums font-bold">${escapeHtml(i.docNo)}</td><td>${escapeHtml(i.partyName)}</td><td>${escapeHtml(PAYMENT_METHOD_LABELS[i.method] || i.method)}</td><td class="text-right tabular-nums">${fmtMoney(i.amount)}</td></tr>`
                )
                .join('')
            : '<tr><td colspan="5" class="text-center">- ไม่มีรายการรับเงิน -</td></tr>'
        }
      </tbody>
    </table>

    <div class="section-title">3. รายละเอียดรายการจ่ายเงินออก (${fmtInt(r.outflows?.length)} รายการ)</div>
    <table class="print-table compact">
      <thead><tr><th style="width:48px;">เวลา</th><th style="width:105px;">เลขเอกสาร</th><th>ผู้รับเงิน / คู่ค้า</th><th style="width:95px;">ช่องทาง</th><th style="width:95px;" class="text-right">จำนวนเงิน</th></tr></thead>
      <tbody>
        ${
          (r.outflows || []).length
            ? r.outflows
                .map(
                  (o) => `<tr><td class="tabular-nums">${fmtTimeOnly(o.paidAt)}</td><td class="tabular-nums font-bold">${escapeHtml(o.docNo)}</td><td>${escapeHtml(o.partyName)}</td><td>${escapeHtml(PAYMENT_METHOD_LABELS[o.method] || o.method)}</td><td class="text-right tabular-nums">${fmtMoney(o.amount)}</td></tr>`
                )
                .join('')
            : '<tr><td colspan="5" class="text-center">- ไม่มีรายการจ่ายเงิน -</td></tr>'
        }
      </tbody>
    </table>

    ${signatureBlock([
      { role: 'ผู้จัดทำ / แคชเชียร์', name: '' },
      { role: 'ฝ่ายบัญชีผู้ตรวจสอบ', name: '' },
      { role: 'ผู้จัดการ / ผู้อนุมัติ', name: '' },
    ])}
  `;
}

// 7. ใบงานศูนย์บริการ / ใบงานช่าง (Job Card: ซ่อม / แต่ง / เคลม)
function renderServiceJob(j) {
  const c = j.customerId || {};
  const v = j.vehicleInfo || {};
  const plateFull = [v.licensePlate, v.licenseProvince].filter(Boolean).join(' ') || '-';
  const discountAmount = Number(j.discountAmount || 0);
  const mechanicName = j.assignedMechanicId?.fullName || '';

  return `
    ${headerBlock({
      title: `ใบงานช่าง / ศูนย์บริการ (${DOC_TYPE_LABELS[j.jobType] || j.jobType})`,
      subtitle: j.jobType === 'CLAIM' ? `งานเคลม: ${CLAIM_CATEGORY_LABELS[j.claimCategory] || j.claimCategory} ${j.claimReferenceNo ? '(' + j.claimReferenceNo + ')' : ''}` : 'MECHANIC SERVICE JOB CARD',
      docNo: j.jobNo,
      date: j.createdAt,
    })}

    <div class="info-grid">
      <div class="info-row"><span class="info-label">ชื่อลูกค้า:</span><span class="font-bold">${escapeHtml(c.fullName || '-')}</span></div>
      <div class="info-row"><span class="info-label">เบอร์โทร / บัตร:</span><span class="tabular-nums">${escapeHtml(c.phone || '-')} ${c.idCardOrTaxId ? '• ' + escapeHtml(c.idCardOrTaxId) : ''}</span></div>
      <div class="info-row"><span class="info-label">ยี่ห้อ / รุ่นรถ:</span><span class="font-bold">${escapeHtml(v.brand || '-')} ${escapeHtml(v.model || '-')}</span></div>
      <div class="info-row"><span class="info-label">ทะเบียน / เลขไมล์:</span><span>${escapeHtml(plateFull)} / ${fmtInt(v.mileage)} กม.</span></div>
      <div class="info-row"><span class="info-label">เลขตัวถัง (VIN):</span><span class="tabular-nums">${escapeHtml(v.vin || '-')}</span></div>
      <div class="info-row"><span class="info-label">ช่างผู้รับผิดชอบ:</span><span class="font-bold">${escapeHtml(mechanicName || '-')} • สถานะ: ${escapeHtml(statusLabel(j.status))}</span></div>
    </div>

    <div class="note-box" style="margin-bottom:10px;">
      <div><strong>อาการแจ้งซ่อม / ความต้องการของลูกค้า:</strong> ${escapeHtml(j.symptomOrRequest)}</div>
      <div style="margin-top:4px;"><strong>บันทึกการตรวจวิเคราะห์ของช่าง / QC:</strong> ${escapeHtml(j.mechanicNote || '-')} ${j.qcNote ? ' | QC: ' + escapeHtml(j.qcNote) : ''}</div>
    </div>

    <div class="section-title">รายการอะไหล่ ชุดแต่ง และรายการให้บริการของช่าง</div>
    <table class="print-table">
      <thead>
        <tr><th style="width:45px;" class="text-center">ลำดับ</th><th>รายการอะไหล่ / รายการให้บริการ</th><th style="width:70px;" class="text-right">จำนวน</th><th style="width:110px;" class="text-right">ราคา/หน่วย</th><th style="width:120px;" class="text-right">จำนวนเงิน</th></tr>
      </thead>
      <tbody>
        ${(j.issuedParts || [])
          .map(
            (p, idx) => `
          <tr>
            <td class="text-center">${idx + 1}</td>
            <td>[อะไหล่] ${escapeHtml(p.sku ? p.sku + ' - ' : '')}${escapeHtml(p.name)}${p.requisitionNo ? ` <span style="font-size:10.5px; color:#475569;">(ใบเบิก ${escapeHtml(p.requisitionNo)})</span>` : ''}</td>
            <td class="text-right tabular-nums">${fmtInt(p.qty)}</td>
            <td class="text-right tabular-nums">${fmtMoney(p.unitPrice)}</td>
            <td class="text-right tabular-nums">${fmtMoney(Number(p.qty || 0) * Number(p.unitPrice || 0))}</td>
          </tr>
        `
          )
          .join('')}
        ${(j.laborItems || [])
          .map((l, idx) => {
            const qty = Math.max(1, Number(l.qty || 1));
            const unitPrice = l.unitPrice !== undefined ? Number(l.unitPrice) : Number(l.amount || 0);
            const lineAmt = l.amount !== undefined ? Number(l.amount) : qty * unitPrice;
            return `
          <tr>
            <td class="text-center">${(j.issuedParts || []).length + idx + 1}</td>
            <td>[บริการช่าง] ${l.code ? escapeHtml(l.code) + ' - ' : ''}${escapeHtml(l.description)}</td>
            <td class="text-right tabular-nums">${fmtInt(qty)}</td>
            <td class="text-right tabular-nums">${fmtMoney(unitPrice)}</td>
            <td class="text-right tabular-nums">${fmtMoney(lineAmt)}</td>
          </tr>
        `;
          })
          .join('')}
        ${
          !(j.issuedParts || []).length && !(j.laborItems || []).length
            ? '<tr><td colspan="5" class="text-center">- ยังไม่มีรายการอะไหล่หรือรายการให้บริการ -</td></tr>'
            : ''
        }
      </tbody>
    </table>

    <div class="totals-wrap">
      <div class="baht-text-box">
        <div><strong>ยอดค่าใช้จ่ายสุทธิ (ตัวอักษร):</strong></div>
        <div class="font-bold" style="font-size:14px; margin-top:3px;">(${bahtText(j.totalAmount)})</div>
      </div>
      <table class="totals-table tabular-nums">
        <tr><td>รวมค่าอะไหล่/ชุดแต่ง</td><td class="text-right">${fmtMoney(j.totalPartsAmount)}</td></tr>
        <tr><td>รวมค่าแรง/ค่าบริการช่าง</td><td class="text-right">${fmtMoney(j.totalLaborAmount)}</td></tr>
        ${discountAmount > 0 ? `<tr><td>หัก ส่วนลดพิเศษ</td><td class="text-right">-${fmtMoney(discountAmount)}</td></tr>` : ''}
        <tr class="grand-row"><td>รวมเป็นเงินสุทธิ</td><td class="text-right">${fmtMoney(j.totalAmount)}</td></tr>
      </table>
    </div>

    ${signatureBlock([
      { role: 'ลูกค้า / ผู้ส่งซ่อม', name: c.fullName },
      { role: 'ช่างผู้รับผิดชอบ / เปิดใบงาน', name: mechanicName || j.createdBy?.fullName },
      { role: 'ช่างผู้ตรวจ QC', name: j.qcBy?.fullName },
    ])}
  `;
}

// 10. ใบเบิกอะไหล่ / ชุดแต่ง (Part Requisition: ฝ่ายช่าง → ฝ่ายสต็อก)
function renderPartRequisition(r) {
  const refLabel = PART_REQ_REF_LABELS[r.refType] || r.refType || '-';
  const statusText = PART_REQ_STATUS_LABELS[r.status] || statusLabel(r.status);
  const items = Array.isArray(r.items) ? r.items : [];
  const totalQty = items.reduce((s, it) => s + Number(it.qty || 0), 0);
  const grandTotal =
    r.totalAmount !== undefined
      ? Number(r.totalAmount)
      : items.reduce((s, it) => s + Number(it.totalPrice ?? Number(it.qty || 0) * Number(it.unitPrice || 0)), 0);

  return `
    ${r.status === 'CANCELLED' || r.status === 'REJECTED' ? `<div class="void-stamp">${r.status === 'REJECTED' ? 'ไม่อนุมัติ / REJECTED' : 'ยกเลิก / CANCELLED'}</div>` : ''}
    ${headerBlock({
      title: 'ใบเบิกอะไหล่ / ชุดแต่ง (PART REQUISITION)',
      subtitle: 'เอกสารขอเบิกและอนุมัติจ่ายอะไหล่ระหว่างฝ่ายช่างและฝ่ายสต็อก',
      docNo: r.reqNo,
      date: r.requestedAt || r.createdAt,
    })}

    <div class="info-grid">
      <div class="info-row"><span class="info-label">ประเภทการเบิก:</span><span class="font-bold">${escapeHtml(refLabel)}</span></div>
      <div class="info-row"><span class="info-label">เอกสารอ้างอิง:</span><span class="tabular-nums font-bold">${escapeHtml(r.refDocNo || '-')}</span></div>
      <div class="info-row"><span class="info-label">รถ / ทะเบียน / VIN:</span><span>${escapeHtml(r.vehicleLabel || '-')}</span></div>
      <div class="info-row"><span class="info-label">สถานะใบเบิก:</span><span class="font-bold">${escapeHtml(statusText)}</span></div>
      <div class="info-row"><span class="info-label">ช่างผู้ขอเบิก:</span><span>${escapeHtml(r.requestedBy?.fullName || '-')} (${fmtDate(r.requestedAt || r.createdAt, true)})</span></div>
      <div class="info-row"><span class="info-label">ฝ่ายสต็อกผู้จ่าย:</span><span>${escapeHtml(r.issuedBy?.fullName || '-')} ${r.issuedAt ? '(' + fmtDate(r.issuedAt, true) + ')' : ''}</span></div>
    </div>

    <div class="note-box" style="margin-bottom:10px;">
      <div><strong>เหตุผล / รายละเอียดงานที่ขอเบิก:</strong> ${escapeHtml(r.purpose || '-')}</div>
      ${r.note ? `<div style="margin-top:4px;"><strong>หมายเหตุเพิ่มเติม:</strong> ${escapeHtml(r.note)}</div>` : ''}
      ${r.rejectReason ? `<div style="margin-top:4px; color:#be123c; font-weight:700;">เหตุผลที่ไม่อนุมัติ/ยกเลิก: ${escapeHtml(r.rejectReason)}</div>` : ''}
    </div>

    <div class="section-title">รายการอะไหล่ / ชุดแต่งที่ขอเบิก (รวม ${fmtInt(items.length)} รายการ / ${fmtInt(totalQty)} ชิ้น)</div>
    <table class="print-table">
      <thead>
        <tr>
          <th style="width:45px;" class="text-center">ลำดับ</th>
          <th style="width:115px;">รหัสสินค้า (SKU)</th>
          <th>ชื่ออะไหล่ / ชุดแต่ง</th>
          <th style="width:65px;" class="text-right">จำนวน</th>
          <th style="width:60px;" class="text-center">หน่วย</th>
          <th style="width:95px;" class="text-right">ราคาขาย/หน่วย</th>
          <th style="width:105px;" class="text-right">รวมเป็นเงิน</th>
        </tr>
      </thead>
      <tbody>
        ${
          items.length
            ? items
                .map((it, idx) => {
                  const lineTotal =
                    it.totalPrice !== undefined
                      ? Number(it.totalPrice)
                      : Number(it.qty || 0) * Number(it.unitPrice || 0);
                  return `
                <tr>
                  <td class="text-center">${idx + 1}</td>
                  <td class="tabular-nums">${escapeHtml(it.sku || '-')}</td>
                  <td>${escapeHtml(it.name)}${it.note ? `<div style="font-size:10.5px; color:#64748b;">${escapeHtml(it.note)}</div>` : ''}</td>
                  <td class="text-right tabular-nums font-bold">${fmtInt(it.qty)}</td>
                  <td class="text-center">${escapeHtml(it.unit || 'ชิ้น')}</td>
                  <td class="text-right tabular-nums">${fmtMoney(it.unitPrice)}</td>
                  <td class="text-right tabular-nums">${fmtMoney(lineTotal)}</td>
                </tr>
              `;
                })
                .join('')
            : '<tr><td colspan="7" class="text-center">- ไม่มีรายการอะไหล่ -</td></tr>'
        }
      </tbody>
    </table>

    <div class="totals-wrap">
      <div class="baht-text-box">
        <div><strong>มูลค่าอะไหล่ตามราคาขายรวม (ตัวอักษร):</strong></div>
        <div class="font-bold" style="font-size:14px; margin-top:3px;">(${bahtText(grandTotal)})</div>
      </div>
      <table class="totals-table tabular-nums">
        <tr><td>จำนวนชิ้นที่ขอเบิกรวม</td><td class="text-right">${fmtInt(totalQty)} ชิ้น</td></tr>
        <tr class="grand-row"><td>มูลค่าอะไหล่รวมสุทธิ</td><td class="text-right">${fmtMoney(grandTotal)}</td></tr>
      </table>
    </div>

    ${signatureBlock([
      { role: 'ช่างผู้ขอเบิกอะไหล่', name: r.requestedBy?.fullName },
      { role: 'ฝ่ายสต็อกผู้จ่ายอะไหล่', name: r.issuedBy?.fullName },
      { role: 'ผู้ตรวจสอบ / หัวหน้าช่าง', name: '' },
    ])}
  `;
}

const THAI_MONTHS_FULL = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

const MANUAL_GEAR_RX =
  /\b(wave|super\s*cub|finn|exciter|r15|r3|mt-?15|mt-?03|cbr|cb\s?\d|crf|rebel|monkey|dax|ct\s?125|msx|grom|pg-?1|xsr|wr\s?155)\b/i;

function getThaiDateParts(dateVal) {
  if (!dateVal) return { day: '', month: '', yearBE: '', full: '' };
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return { day: '', month: '', yearBE: '', full: '' };
  const day = String(d.getDate());
  const month = THAI_MONTHS_FULL[d.getMonth()] || '';
  const yearBE = String(d.getFullYear() + 543);
  return { day, month, yearBE, full: `${day} ${month} ${yearBE}` };
}

function inferGearType(modelText = '') {
  const txt = String(modelText || '').trim();
  if (!txt) return '';
  return MANUAL_GEAR_RX.test(txt) ? 'ธรรมดา' : 'อัตโนมัติ';
}

function hasAnyAddress(addr = {}) {
  return Boolean(
    addr &&
      (addr.houseNo ||
        addr.moo ||
        addr.soi ||
        addr.road ||
        addr.subDistrict ||
        addr.district ||
        addr.province)
  );
}

function emptyParty() {
  return {
    displayName: '',
    age: '',
    nationality: '',
    idCardOrTaxId: '',
    idCardIssuedBy: '',
    phone: '',
    addressDetail: {
      houseNo: '',
      moo: '',
      soi: '',
      road: '',
      subDistrict: '',
      district: '',
      province: '',
    },
  };
}

function buildOwnerParty(shopProfile = {}) {
  const op = shopProfile.ownerParty || {};
  const shopName = String(shopProfile.shopName || '').trim();
  const ownerFull = `${op.prefix || ''}${op.fullName || ''}`.trim();
  const displayName = ownerFull || shopName;
  const addr = hasAnyAddress(op.addressDetail)
    ? op.addressDetail
    : parseThaiAddress(shopProfile.address || '');

  return {
    displayName,
    age: op.age !== undefined && op.age !== null && op.age !== '' ? String(op.age) : '',
    nationality: op.nationality || (ownerFull ? 'ไทย' : ''),
    idCardOrTaxId: op.idCardNo || shopProfile.taxId || '',
    idCardIssuedBy: op.idCardIssuedBy || '',
    phone: op.phone || shopProfile.phone || '',
    contractPlace:
      op.contractPlace ||
      [shopProfile.shopName, shopProfile.branchName].filter(Boolean).join(' ').trim(),
    addressDetail: {
      houseNo: addr.houseNo || '',
      moo: addr.moo || '',
      soi: addr.soi || '',
      road: addr.road || '',
      subDistrict: addr.subDistrict || '',
      district: addr.district || '',
      province: addr.province || '',
    },
  };
}

function buildCustomerParty(cust = {}, fallbackName = '', fallbackIdCard = '') {
  const displayName = String(cust?.fullName || fallbackName || '').trim();
  const ageVal = cust?.birthdate ? calcAgeFromIso(cust.birthdate) : null;
  const addr = parseThaiAddress(cust?.address || '');
  return {
    displayName,
    age: ageVal !== null ? String(ageVal) : '',
    nationality: cust?.customerType === 'COMPANY' ? '' : displayName ? 'ไทย' : '',
    idCardOrTaxId: String(cust?.idCardOrTaxId || fallbackIdCard || '').trim(),
    idCardIssuedBy: '',
    phone: String(cust?.phone || '').trim(),
    addressDetail: addr,
  };
}

function buildPurchaseSellerParty(doc = {}) {
  const si = doc.sellerInfo || {};
  const linkedCust = si.customerId && typeof si.customerId === 'object' ? si.customerId : {};
  const sup = doc.supplierId || {};
  const isUsed = doc.docType === 'USED_APPRAISAL';
  const displayName = String(
    (isUsed ? si.name || linkedCust.fullName : sup.name) || si.name || linkedCust.fullName || sup.name || ''
  ).trim();
  const rawAddr =
    (isUsed
      ? si.address || linkedCust.address || sup.address
      : sup.address || si.address || linkedCust.address) || '';
  const addr = parseThaiAddress(rawAddr);
  const birth = si.birthdate || linkedCust.birthdate || '';
  const ageVal = birth ? calcAgeFromIso(birth) : null;
  return {
    displayName,
    age: ageVal !== null ? String(ageVal) : '',
    nationality: isUsed && displayName ? 'ไทย' : '',
    idCardOrTaxId: String(
      (isUsed ? si.idCard || linkedCust.idCardOrTaxId : sup.taxId) ||
        si.idCard ||
        linkedCust.idCardOrTaxId ||
        sup.taxId ||
        ''
    ).trim(),
    idCardIssuedBy: '',
    phone: String(
      (isUsed ? si.phone || linkedCust.phone : sup.phone) || si.phone || linkedCust.phone || sup.phone || ''
    ).trim(),
    addressDetail: addr,
  };
}

function buildTransferFormData(src, data, shopProfile) {
  if (!src || !data) return null;
  const owner = buildOwnerParty(shopProfile || {});
  const shopDisplay = [shopProfile?.shopName, shopProfile?.branchName].filter(Boolean).join(' ').trim();

  if (src === 'PURCHASE') {
    const lv = data.linkedVehicleId && typeof data.linkedVehicleId === 'object' ? data.linkedVehicleId : null;
    const vi = data.vehicleInfo || {};
    const firstItem = (data.items || [])[0] || {};
    const modelName = lv
      ? [lv.modelSnapshot?.modelName, lv.modelSnapshot?.subModel].filter(Boolean).join(' ').trim()
      : [vi.modelName, vi.subModel].filter(Boolean).join(' ').trim() || firstItem.modelSnapshot || firstItem.name || '';
    const brand = lv?.brand || vi.brand || firstItem.brand || '';
    const priceRaw =
      data.docType === 'USED_APPRAISAL'
        ? data.requestedBuyPrice !== undefined
          ? data.requestedBuyPrice
          : data.totalAmount
        : data.totalAmount;
    const hasPrice = priceRaw !== undefined && priceRaw !== null && Number(priceRaw) > 0;

    return {
      source: 'PURCHASE',
      docNo: data.docNo || '',
      date: getThaiDateParts(data.receivedAt || data.approvedAt || data.createdAt),
      contractPlace: owner.contractPlace || shopDisplay,
      companyName: shopDisplay,
      companyTaxId: shopProfile?.taxId || '',
      seller: buildPurchaseSellerParty(data),
      buyer: owner,
      applicantName: owner.displayName,
      vehicle: {
        type: 'รถจักรยานยนต์',
        brand,
        model: modelName,
        year: lv?.year || vi.year ? String(lv?.year || vi.year) : '',
        gear: inferGearType(modelName),
        color: lv?.color || vi.color || firstItem.color || '',
        licensePlate: lv?.licensePlate || vi.licensePlate || '',
        licenseProvince: lv?.licenseProvince || vi.licenseProvince || '',
        engineNo: lv?.engineNo || vi.engineNo || '',
        vin: lv?.vin || vi.vin || '',
        engineType: 'เบนซิน',
      },
      payment: {
        hasPrice,
        price: hasPrice ? Number(priceRaw) : 0,
        priceText: hasPrice ? bahtText(Number(priceRaw)) : '',
        isCash: false,
        isTransfer: false,
        isCheque: false,
        isFinance: false,
        financeCompanyName: '',
      },
    };
  }

  // SALE or DELIVERY
  const isDelivery = src === 'DELIVERY';
  const deal = isDelivery ? data.salesDealId || {} : data;
  const v = data.vehicleId && typeof data.vehicleId === 'object' ? data.vehicleId : {};
  const cust = data.customerId && typeof data.customerId === 'object' ? data.customerId : {};
  const modelName = [v.modelSnapshot?.modelName, v.modelSnapshot?.subModel].filter(Boolean).join(' ').trim();

  const accSum = (deal.bundledAccessories || []).reduce(
    (s, a) => s + Number(a.qty || 0) * Number(a.unitPrice || 0),
    0
  );
  const netPrice = Math.max(
    0,
    Number(deal.vehiclePrice || 0) + accSum - Number(deal.discountAmount || 0)
  );
  const hasPrice = netPrice > 0;

  const payments = Array.isArray(deal.payments) ? deal.payments : [];
  const methods = new Set(payments.map((p) => p.method));
  const isFinance = deal.saleType === 'FINANCE';
  const financeCompanyName = deal.financeInfo?.financeCompanyId?.name || '';
  const isCheque = methods.has('CHEQUE');
  const isTransfer = methods.has('TRANSFER') || methods.has('QR');
  const isCash = !isFinance && !isCheque && (!isTransfer || methods.has('CASH'));

  return {
    source: src,
    docNo: data.docNo || deal.docNo || '',
    date: getThaiDateParts(isDelivery ? data.deliveryDate || data.createdAt : deal.verifiedAt || deal.createdAt),
    contractPlace: owner.contractPlace || shopDisplay,
    companyName: shopDisplay,
    companyTaxId: shopProfile?.taxId || '',
    seller: owner,
    buyer: buildCustomerParty(cust, data.receiverName, data.receiverIdCard),
    applicantName: owner.displayName,
    vehicle: {
      type: 'รถจักรยานยนต์',
      brand: v.brand || '',
      model: modelName,
      year: v.year ? String(v.year) : '',
      gear: inferGearType(modelName),
      color: v.color || '',
      licensePlate: v.licensePlate || '',
      licenseProvince: v.licenseProvince || '',
      engineNo: v.engineNo || '',
      vin: v.vin || '',
      engineType: 'เบนซิน',
    },
    payment: {
      hasPrice,
      price: netPrice,
      priceText: hasPrice ? bahtText(netPrice) : '',
      isCash,
      isTransfer,
      isCheque,
      isFinance,
      financeCompanyName,
    },
  };
}

function dot(flexGrow = 1, value = '', { fixedWidth = '', left = false, small = false } = {}) {
  const txt = value !== undefined && value !== null ? String(value).trim() : '';
  const cls = ['dot-fill', left ? 'left' : '', small || txt.length > 26 ? 'sm-text' : '']
    .filter(Boolean)
    .join(' ');
  const style = fixedWidth
    ? `flex:0 0 ${fixedWidth}; width:${fixedWidth};`
    : `flex:${flexGrow} 1 0;`;
  return `<span class="${cls}" style="${style}">${txt ? escapeHtml(txt) : '&nbsp;'}</span>`;
}

// 8. สัญญาซื้อขายรถจักรยานยนต์ (1 หน้า A4 ตรงตามต้นฉบับ — รองรับทั้งกรอกอัตโนมัติและแบบเปล่า)
function renderBlankSaleContract(breakBefore = false, formData = null, copyForLabel = '') {
  const d = autoFillEnabled ? formData : null;
  const seller = d?.seller || emptyParty();
  const buyer = d?.buyer || emptyParty();
  const sa = seller.addressDetail || {};
  const ba = buyer.addressDetail || {};
  const v = d?.vehicle || {};
  const pay = d?.payment || {};
  const dt = d?.date || {};
  const chk = (on) => `<span class="chk-box">${on ? '✓' : '&nbsp;'}</span>`;

  return `
    <div class="a4-subpage blank-contract ${breakBefore ? 'a4-page-break-before' : ''}">
      <div class="bc-title">สัญญาซื้อขายรถจักรยานยนต์</div>

      <div class="bc-row">
        <span>สัญญาฉบับนี้จัดทำขึ้น ณ</span>${dot(2.3, d?.contractPlace || '')}
        <span>เมื่อวันที่</span>${dot(1.1, dt.full || '')}
      </div>

      <div class="bc-row bc-indent" style="margin-top: 8px;">
        <span>${seller.displayName ? 'ระหว่าง' : 'ระหว่าง นาย / นาง / นางสาว'}</span>${dot(2.2, seller.displayName)}
        <span>อายุ</span>${dot(0.55, seller.age)}
        <span>อาศัยอยู่บ้านเลขที่</span>${dot(0.8, sa.houseNo)}
      </div>
      <div class="bc-row">
        <span>ตรอก/ซอย</span>${dot(1.0, sa.soi)}
        <span>ถนน</span>${dot(1.0, sa.road)}
        <span>ตำบล/แขวง</span>${dot(1.0, sa.subDistrict)}
        <span>อำเภอ/เขต</span>${dot(1.0, sa.district)}
      </div>
      <div class="bc-row">
        <span>จังหวัด</span>${dot(1.0, sa.province)}
        <span>บัตรประจำตัวประชาชนเลขที่</span>${dot(1.2, seller.idCardOrTaxId)}
        <span>ออกให้โดย</span>${dot(1.2, seller.idCardIssuedBy)}
        <span>ซึ่ง</span>
      </div>
      <div class="bc-line-plain">ต่อไปในสัญญาจะเรียกว่า “ผู้ขาย”</div>

      <div class="bc-row bc-indent" style="margin-top: 4px;">
        <span>${buyer.displayName ? 'ฝ่ายหนึ่งกับ' : 'ฝ่ายหนึ่งกับ นาย / นาง / นางสาว'}</span>${dot(2.1, buyer.displayName)}
        <span>อายุ</span>${dot(0.55, buyer.age)}
        <span>อาศัยอยู่บ้านเลขที่</span>${dot(0.8, ba.houseNo)}
      </div>
      <div class="bc-row">
        <span>ตรอก/ซอย</span>${dot(1.0, ba.soi)}
        <span>ถนน</span>${dot(1.0, ba.road)}
        <span>ตำบล/แขวง</span>${dot(1.0, ba.subDistrict)}
        <span>อำเภอ/เขต</span>${dot(1.0, ba.district)}
      </div>
      <div class="bc-row">
        <span>จังหวัด</span>${dot(1.0, ba.province)}
        <span>บัตรประจำตัวประชาชนเลขที่</span>${dot(1.2, buyer.idCardOrTaxId)}
        <span>ออกให้โดย</span>${dot(1.2, buyer.idCardIssuedBy)}
        <span>ซึ่ง</span>
      </div>
      <div class="bc-line-plain">ต่อไปในสัญญาจะเรียกว่า “ผู้ซื้อ” ฝ่ายหนึ่ง</div>

      <div class="bc-para" style="margin-top: 6px;">คู่สัญญาทั้งสองฝ่ายตกลงเงื่อนไขสัญญากันไว้ โดยมีรายละเอียดดังนี้</div>

      <div class="bc-row bc-indent" style="margin-top: 4px;">
        <span>ข้อ 1. ผู้ซื้อตกลงซื้อ และผู้ขายตกลงขายรถจักรยานยนต์ ประเภท</span>${dot(1.2, v.type || '')}
        <span>ยี่ห้อ</span>${dot(1.2, v.brand || '')}
      </div>
      <div class="bc-row">
        <span>รุ่น</span>${dot(1.1, v.model || '')}
        <span>ปี</span>${dot(0.55, v.year || '')}
        <span>เกียร์</span>${dot(0.8, v.gear || '')}
        <span>สี</span>${dot(0.85, v.color || '')}
        <span>หมายเลขทะเบียน</span>${dot(1.3, [v.licensePlate, v.licenseProvince].filter(Boolean).join(' '))}
      </div>
      <div class="bc-row">
        <span>หมายเลขเครื่อง</span>${dot(1.2, v.engineNo || '')}
        <span>หมายเลขตัวถังรถจักรยานยนต์</span>${dot(1.5, v.vin || '')}
      </div>
      <div class="bc-line-plain">
        ทั้งนี้ รายละเอียดของรถจักรยานยนต์ปรากฏตามสมุดคู่มือทะเบียนรถจักรยานยนต์แนบท้ายสัญญา และถือเป็นส่วนหนึ่งของสัญญานี้
      </div>

      <div class="bc-row bc-indent" style="margin-top: 8px;">
        <span>ข้อ 2. คู่สัญญาทั้งสองฝ่ายตกลงซื้อขายรถจักรยานยนต์คันดังกล่าว ในราคาทั้งสิ้น</span>${dot(1.3, pay.hasPrice ? fmtMoney(pay.price) : '')}
        <span>บาท</span>
      </div>
      <div class="bc-row">
        <span>(</span>${dot(1.7, pay.hasPrice ? pay.priceText : '')}<span>) ผู้ซื้อได้ชำระเงินทั้งหมดในวันทำสัญญาฉบับนี้แล้ว ชำระโดย</span>
      </div>
      <div class="bc-row">
        <span>${chk(pay.isCash)}เงินสด</span>
        <span style="margin-left:6px;">${chk(pay.isCheque)}เช็ค ธนาคาร</span>${dot(1.1, '')}
        <span>สาขา</span>${dot(1.0, '')}
        <span>เลขที่เช็ค</span>${dot(1.0, '')}
      </div>
      ${
        pay.isFinance || pay.isTransfer
          ? `<div class="bc-finance-note">
              ${
                pay.isFinance
                  ? `${chk(true)} ชำระผ่านบริษัทไฟแนนซ์: <strong>${escapeHtml(pay.financeCompanyName || '-')}</strong>`
                  : `${chk(true)} โอนเงินผ่านบัญชีธนาคาร / QR PromptPay`
              }
              ${d?.companyName ? ` • อ้างอิง ${escapeHtml(d.companyName)} (${escapeHtml(d.docNo || '-')})` : ''}
            </div>`
          : ''
      }

      <div class="bc-para" style="margin-top: 8px;">
        ข้อ 3. ผู้ขายได้ทำการส่งมอบรถให้กับผู้ซื้อแล้ว ในสภาพเรียบร้อยตรงตามวัตถุประสงค์ของผู้ซื้อทุกประการ และให้ถือว่ากรรมสิทธิ์ในรถจักรยานยนต์ได้โอนให้กับผู้ซื้อเรียบร้อยแล้วในวันทำสัญญานี้
      </div>

      <div class="bc-para" style="margin-top: 6px;">
        ข้อ 4. ผู้ซื้อตกลงจะดำเนินการเปลี่ยนแปลงชื่อเจ้าของรถจักรยานยนต์ในสมุดคู่มือทะเบียนรถจักรยานยนต์ด้วยค่าใช้จ่ายของผู้ซื้อเองทั้งสิ้น โดยผู้ขายได้จัดทำหนังสือมอบอำนาจ และเอกสารที่เกี่ยวข้องกับการดำเนินการดังกล่าวมอบให้ผู้ซื้อเรียบร้อยแล้วในวันทำสัญญานี้
      </div>

      <div class="bc-para" style="margin-top: 6px;">
        ทั้งนี้ ในระหว่างที่ผู้ซื้อดำเนินการตามวรรคแรก หากผู้ซื้อกระทำการใดๆ หรือยินยอมให้บุคคลภายนอกกระทำการใดๆ ที่มีผลให้ผู้ขายได้รับความเดือดร้อน หรือได้รับความเสียหาย ผู้ขายมีสิทธิที่จะเรียกค่าเสียหายจากผู้ซื้อได้ทันที
      </div>

      <div class="bc-para" style="margin-top: 4px;">
        สัญญานี้ทำขึ้นเป็นสองฉบับ มีข้อความถูกต้องตรงกัน ทั้งสองฝ่ายได้ทราบและเข้าใจข้อความโดยตลอดดีแล้ว เห็นว่าตรงตามเจตนาของตน จึงได้ลงลายมือชื่อ ไว้เป็นสำคัญต่อหน้าพยาน และต่างยึดถือไว้ฝ่ายละฉบับ ฉบับนี้สำหรับ${dot(0, copyForLabel, { fixedWidth: '115px' })}
      </div>

      <div class="bc-sig-grid">
        <div class="bc-sig-item">
          <div>ลงชื่อ.......................................................(ผู้ขาย)</div>
          <div>(${escapeHtml(seller.displayName || '...........................................................')})</div>
        </div>
        <div class="bc-sig-item">
          <div>ลงชื่อ.......................................................(ผู้ซื้อ)</div>
          <div>(${escapeHtml(buyer.displayName || '...........................................................')})</div>
        </div>
        <div class="bc-sig-item">
          <div>ลงชื่อ.......................................................(พยาน)</div>
          <div>(...........................................................)</div>
        </div>
        <div class="bc-sig-item">
          <div>ลงชื่อ.......................................................(พยาน)</div>
          <div>(...........................................................)</div>
        </div>
      </div>
    </div>
  `;
}

// 9. แบบคำขอโอนและรับโอน กรมการขนส่งทางบก ขส.บ. 10 ท.-11-ท. (2 หน้า A4 หน้า-หลัง — รองรับกรอกอัตโนมัติ / โอนลอย / แบบเปล่า)
function renderBlankDltTransfer(breakBeforePage1 = false, formData = null) {
  const d = autoFillEnabled ? formData : null;
  const seller = d?.seller || emptyParty();
  const buyer = d && !openTransferMode ? d.buyer || emptyParty() : emptyParty();
  const sa = seller.addressDetail || {};
  const ba = buyer.addressDetail || {};
  const v = d?.vehicle || {};
  const pay = d && !openTransferMode ? d.payment || {} : {};
  const dt = d?.date || {};
  const applicantName = d?.applicantName || '';

  const page1 = `
    <div class="a4-subpage blank-dlt ${breakBeforePage1 ? 'a4-page-break-before' : ''}">
      <div class="dlt-top-area">
        <div class="dlt-center-head">
          <div class="dlt-dept">กรมการขนส่งทางบก</div>
          <div class="dlt-form-title">แบบคำขอโอนและรับโอน</div>
        </div>
        <div class="dlt-recv-box">
          <div class="dlt-row"><span>คำขอที่</span>${dot(1)}</div>
          <div class="dlt-row"><span>รับวันที่</span>${dot(1)}</div>
          <div class="dlt-row"><span>ผู้รับ</span>${dot(1)}</div>
        </div>
      </div>

      <div class="dlt-date-line">
        <span>วันที่</span>${dot(0, dt.day || '', { fixedWidth: '56px' })}
        <span>เดือน</span>${dot(0, dt.month || '', { fixedWidth: '120px' })}
        <span>พ.ศ.</span>${dot(0, dt.yearBE || '', { fixedWidth: '72px' })}
      </div>

      <div style="font-weight:700; margin-bottom:4px;">เรียน นายทะเบียน</div>

      <!-- ส่วนผู้โอน -->
      <div class="dlt-row dlt-indent">
        <span>ข้าพเจ้าผู้โอนชื่อ</span>${dot(2.4, seller.displayName)}
        <span>อายุ</span>${dot(0.45, seller.age)}
        <span>ปี สัญชาติ</span>${dot(0.75, seller.nationality)}
      </div>
      <div class="dlt-row">
        <span>อยู่บ้านเลขที่</span>${dot(0.8, sa.houseNo)}
        <span>หมู่ที่</span>${dot(0.45, sa.moo)}
        <span>ซอย</span>${dot(1.3, sa.soi)}
        <span>ถนน</span>${dot(1.3, sa.road)}
      </div>
      <div class="dlt-row">
        <span>ตำบล/แขวง</span>${dot(1.1, sa.subDistrict)}
        <span>อำเภอ/เขต</span>${dot(1.1, sa.district)}
        <span>จังหวัด</span>${dot(1.0, sa.province)}
      </div>
      <div class="dlt-row">
        <span>โทรศัพท์</span>${dot(0, seller.phone, { fixedWidth: '185px' })}
      </div>

      <!-- ส่วนผู้รับโอน -->
      <div class="dlt-row dlt-indent dlt-section-gap">
        <span>ข้าพเจ้าผู้รับโอนชื่อ</span>${dot(2.3, buyer.displayName)}
        <span>อายุ</span>${dot(0.45, buyer.age)}
        <span>ปี สัญชาติ</span>${dot(0.75, buyer.nationality)}
      </div>
      <div class="dlt-row">
        <span>อยู่บ้านเลขที่</span>${dot(0.8, ba.houseNo)}
        <span>หมู่ที่</span>${dot(0.45, ba.moo)}
        <span>ซอย</span>${dot(1.3, ba.soi)}
        <span>ถนน</span>${dot(1.3, ba.road)}
      </div>
      <div class="dlt-row">
        <span>ตำบล/แขวง</span>${dot(1.1, ba.subDistrict)}
        <span>อำเภอ/เขต</span>${dot(1.1, ba.district)}
        <span>จังหวัด</span>${dot(1.0, ba.province)}
      </div>
      <div class="dlt-row">
        <span>โทรศัพท์</span>${dot(0, buyer.phone, { fixedWidth: '185px' })}
      </div>

      <!-- รายละเอียดรถและราคา -->
      <div class="dlt-row dlt-indent dlt-section-gap">
        <span>ขอแจ้งต่อนายทะเบียนว่า ผู้โอนได้โอนรถคันเลขทะเบียน</span>${dot(1.2, v.licensePlate || '')}
        <span>จังหวัด</span>${dot(1.0, v.licenseProvince || '')}
      </div>
      <div class="dlt-row">
        <span>ชนิดรถ</span>${dot(1.0, v.type || '')}
        <span>เลขตัวรถ</span>${dot(1.35, v.vin || '')}
        <span>ชนิดเครื่องยนต์</span>${dot(0.85, v.engineType || '')}
      </div>
      <div class="dlt-row">
        <span>เลขเครื่องยนต์</span>${dot(2.6, v.engineNo || '')}
        <span>ให้แก่ผู้รับโอนแล้ว</span>
      </div>
      <div class="dlt-row">
        <span>โดยซื้อขายในราคา</span>${dot(1.1, pay.hasPrice ? fmtMoney(pay.price) : '')}
        <span>บาท (</span>${dot(1.8, pay.hasPrice ? pay.priceText : '')}<span>)</span>
      </div>

      <!-- หลักฐานประกอบคำขอ ข้อ 1-6 -->
      <div class="dlt-indent dlt-section-gap">พร้อมนี้ได้แนบหลักฐานประกอบคำขอ ดังนี้</div>
      <div class="dlt-attach-grid">
        <div class="dlt-attach-item"><span>1.</span>${dot(1)}</div>
        <div class="dlt-attach-item"><span>2.</span>${dot(1)}</div>
        <div class="dlt-attach-item"><span>3.</span>${dot(1)}</div>
        <div class="dlt-attach-item"><span>4.</span>${dot(1)}</div>
        <div class="dlt-attach-item"><span>5.</span>${dot(1)}</div>
        <div class="dlt-attach-item"><span>6.</span>${dot(1)}</div>
      </div>

      <!-- ลายเซ็น 4 จุด -->
      <div class="dlt-sig-grid">
        <div class="dlt-sig-cell">
          <div>ลงชื่อ......................................................ผู้โอน</div>
          <div>(${escapeHtml(seller.displayName || '......................................................')})</div>
        </div>
        <div class="dlt-sig-cell">
          <div>ลงชื่อ......................................................ผู้รับโอน</div>
          <div>(${escapeHtml(buyer.displayName || '......................................................')})</div>
        </div>
        <div class="dlt-sig-cell">
          <div style="margin-bottom:6px;">ขอรับรองว่าเป็นลายมือชื่อของผู้โอนจริง</div>
          <div>ลงชื่อ......................................................ผู้รับโอน</div>
          <div>(${escapeHtml(buyer.displayName || '......................................................')})</div>
        </div>
        <div class="dlt-sig-cell">
          <div style="margin-bottom:6px;">&nbsp;</div>
          <div>ลงชื่อ......................................................ผู้ยื่นคำขอ</div>
          <div>(${escapeHtml(applicantName || '......................................................')})</div>
        </div>
      </div>

      <div class="dlt-form-code-bottom">ขส.บ. 10 ท.-11-ท.</div>
    </div>
  `;

  const page2 = `
    <div class="a4-subpage blank-dlt-back a4-page-break-before">
      <div class="dlt-back-head">
        <div>เฉพาะเจ้าหน้าที่</div>
        <div>บันทึกการตรวจสอบรถ</div>
      </div>

      <div class="dlt-row dlt-indent">
        <span>ได้ตรวจสอบรถคันเลขทะเบียน</span>${dot(1.1, v.licensePlate || '')}
        <span>จังหวัด</span>${dot(1.1, v.licenseProvince || '')}
        <span>แล้ว ปรากฏว่ามี</span>
      </div>
      <div class="dlt-row">
        <span>เลขตัวรถ เลขเครื่องยนต์ และสีรถ ถูกต้อง</span>${dot(1)}
      </div>
      <div class="dlt-row" style="margin-top:8px;">
        ${dot(1)}
      </div>

      <div class="dlt-inspector-sign">
        <div class="dlt-inspector-sign-inner">
          <div>ลงชื่อ................................................ผู้ตรวจ</div>
          <div>(................................................)</div>
          <div>................../................../..................</div>
        </div>
      </div>

      <table class="dlt-quad-table">
        <tr>
          <td>
            <div>1. ตรวจสอบหลักฐานแล้ว ถูกต้อง</div>
            <div class="dlt-quad-sign">
              <div>ลงชื่อ............................................</div>
              <div>(............................................)</div>
              <div>วันที่............/............/............</div>
            </div>
          </td>
          <td>
            <div>3. ได้รับเงินและออกใบเสร็จรับเงินแล้ว</div>
            <div class="dlt-quad-sign">
              <div>ลงชื่อ............................................</div>
              <div>(............................................)</div>
              <div>วันที่............/............/............</div>
            </div>
          </td>
        </tr>
        <tr>
          <td>
            <div>2. คำนวณค่าธรรมเนียมแล้ว ดังนี้</div>
            <div class="dlt-fee-list">
              <div class="dlt-fee-row"><span>ค่าคำขอ</span><span>5 บาท</span></div>
              <div class="dlt-fee-row"><span>ค่าโอนทะเบียนรถ</span><span>100 บาท</span></div>
              <div class="dlt-fee-row"><span>รวมเงิน</span><span>105 บาท</span></div>
            </div>
            <div class="dlt-quad-sign" style="margin-top:10px;">
              <div>ลงชื่อ............................................</div>
              <div>(............................................)</div>
              <div>วันที่............/............/............</div>
            </div>
          </td>
          <td>
            <div>4. ตรวจสอบหลักฐานและเรื่องราวทั้งหมดแล้ว ถูกต้อง จึงเสนอนายทะเบียน เพื่อลงนามต่อไป</div>
            <div class="dlt-quad-sign">
              <div>ลงชื่อ............................................</div>
              <div>(............................................)</div>
              <div>วันที่............/............/............</div>
            </div>
          </td>
        </tr>
      </table>

      <div class="dlt-step5">
        <div style="font-weight:700; margin-bottom:10px;">5. ลงนามแล้ว</div>
        <div>ลงชื่อ..........................................................</div>
        <div>(..........................................................)</div>
        <div>วันที่.............../.............../...............</div>
      </div>

      <div class="dlt-printer-credit">(โรงพิมพ์ตำรวจ ส.ค. ๒๕๕๕)</div>
    </div>
  `;

  return page1 + page2;
}

function renderSheet() {
  const sheet = document.getElementById('print-sheet');
  const isBlankMulti = ['BLANK_SALE_CONTRACT', 'BLANK_DLT_TRANSFER', 'BLANK_BOTH_FORMS'].includes(docType);
  const execSection = (params.get('section') || 'aging').toLowerCase();
  const isLandscape =
    docType === 'EXEC_REPORT' && ['aging', 'unit_profit', 'overdue_docs'].includes(execSection);
  if (sheet.classList) {
    sheet.classList.toggle('multi-page-host', isBlankMulti);
    sheet.classList.toggle('landscape-sheet', isLandscape);
  }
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
    case 'CREDIT_NOTE':
      sheet.innerHTML = renderCreditNote(currentData);
      break;
    case 'ACCOUNTING_DOC':
      sheet.innerHTML = renderAccountingStatement(currentData);
      break;
    case 'VAT_REPORT':
      sheet.innerHTML = renderVatReport(currentData);
      break;
    case 'DAILY_RECON':
      sheet.innerHTML = renderDailyRecon(currentData);
      break;
    case 'SERVICE_JOB':
      sheet.innerHTML = renderServiceJob(currentData);
      break;
    case 'PART_REQUISITION':
      sheet.innerHTML = renderPartRequisition(currentData);
      break;
    case 'JOURNAL_ENTRY':
      sheet.innerHTML = renderJournalEntryPrint(currentData, { headerBlock, signatureBlock });
      break;
    case 'PNL':
      sheet.innerHTML = renderPnlPrint(currentData, { headerBlock, signatureBlock });
      break;
    case 'BALANCE_SHEET':
      sheet.innerHTML = renderBalanceSheetPrint(currentData, { headerBlock, signatureBlock });
      break;
    case 'EXEC_REPORT':
      sheet.innerHTML = renderExecutiveReportPrint(currentData, execSection, { headerBlock, signatureBlock });
      break;
    case 'BLANK_SALE_CONTRACT':
      sheet.innerHTML = contractTwoCopies
        ? renderBlankSaleContract(false, transferFormData, 'ผู้ซื้อ') +
          renderBlankSaleContract(true, transferFormData, 'ผู้ขาย')
        : renderBlankSaleContract(false, transferFormData);
      break;
    case 'BLANK_DLT_TRANSFER':
      sheet.innerHTML = renderBlankDltTransfer(false, transferFormData);
      break;
    case 'BLANK_BOTH_FORMS':
      sheet.innerHTML =
        renderBlankSaleContract(false, transferFormData) +
        renderBlankDltTransfer(true, transferFormData);
      break;
    default:
      sheet.innerHTML = '<div style="padding:40px; text-align:center; color:#be123c;">ประเภทเอกสารพิมพ์ไม่ถูกต้อง</div>';
  }
}

async function init() {
  document.getElementById('btn-print-now').onclick = () => window.print();
  document.getElementById('btn-close-tab').onclick = () => window.close();

  const blankTitles = {
    BLANK_SALE_CONTRACT: 'สัญญาซื้อขายรถจักรยานยนต์',
    BLANK_DLT_TRANSFER: 'แบบคำขอโอนและรับโอน ขส.บ. 10 ท.-11-ท. (2 หน้า)',
    BLANK_BOTH_FORMS: 'ชุดเอกสาร: สัญญาซื้อขาย + แบบคำขอโอน ขส.บ. 10 (3 หน้า)',
  };

  if (blankTitles[docType]) {
    const sourceEndpointMap = {
      PURCHASE: `/api/purchases/${docId}`,
      SALE: `/api/sales/${docId}`,
      DELIVERY: `/api/deliveries/${docId}`,
    };

    if (docId && sourceEndpointMap[sourceType]) {
      try {
        const [settingsRes, docRes] = await Promise.all([
          api.get('/api/settings'),
          api.get(sourceEndpointMap[sourceType]),
        ]);
        shop = settingsRes.data.shopProfile || {};
        currentData = docRes.data;
        transferFormData = buildTransferFormData(sourceType, currentData, shop);
        autoFillEnabled = true;

        const toggleWrap = document.getElementById('transfer-toggle-wrap');
        const chkAuto = document.getElementById('chk-autofill-mode');
        const chkOpen = document.getElementById('chk-open-transfer-mode');
        const lblOpen = document.getElementById('lbl-open-transfer-mode');
        if (toggleWrap) toggleWrap.style.display = 'inline-flex';
        const lblTwo = document.getElementById('lbl-contract-two-copies');
        const chkTwo = document.getElementById('chk-contract-two-copies');
        if (lblOpen) {
          lblOpen.style.display = docType === 'BLANK_SALE_CONTRACT' ? 'none' : 'inline-block';
        }
        if (lblTwo) {
          lblTwo.style.display = docType === 'BLANK_SALE_CONTRACT' ? 'inline-block' : 'none';
        }
        if (chkTwo) {
          chkTwo.checked = contractTwoCopies;
          chkTwo.onchange = () => {
            contractTwoCopies = chkTwo.checked;
            renderSheet();
          };
        }
        if (chkAuto) {
          chkAuto.checked = autoFillEnabled;
          chkAuto.onchange = () => {
            autoFillEnabled = chkAuto.checked;
            renderSheet();
          };
        }
        if (chkOpen) {
          chkOpen.checked = openTransferMode;
          chkOpen.onchange = () => {
            openTransferMode = chkOpen.checked;
            renderSheet();
          };
        }
      } catch (err) {
        document.getElementById('print-sheet').innerHTML = `
          <div style="padding:40px; text-align:center; color:#be123c;">
            <strong>ไม่สามารถโหลดข้อมูลเอกสารได้</strong><br/>${escapeHtml(err.message)}
          </div>
        `;
        return;
      }
    }

    const docTag = transferFormData?.docNo ? ` — ${transferFormData.docNo}` : ' (แบบฟอร์มเปล่า)';
    document.title = `${blankTitles[docType]}${docTag} — พิมพ์ A4 BW MOTOR`;
    document.getElementById('toolbar-title').textContent = `${blankTitles[docType]}${docTag}`;
    renderSheet();
    return;
  }

  if (docType === 'VAT_REPORT' || docType === 'DAILY_RECON') {
    try {
      const settingsRes = await api.get('/api/settings');
      shop = settingsRes.data.shopProfile || {};
      if (docType === 'VAT_REPORT') {
        const month = params.get('month') || '';
        const includeVoid = params.get('includeVoid') ?? '1';
        const includeNoVat = params.get('includeNoVat') ?? '0';
        const repRes = await api.get('/api/accounting/vat-report', {
          month,
          includeVoid,
          includeNoVat,
        });
        currentData = repRes.data;
        document.title = `รายงานภาษีขาย_${currentData.month || ''} — พิมพ์ A4 BW MOTOR`;
        document.getElementById('toolbar-title').textContent = `รายงานภาษีขาย (ภ.พ.30) — ${formatThaiMonthLabel(
          currentData.month
        )}`;
      } else {
        const date = params.get('date') || '';
        const recRes = await api.get('/api/accounting/reconciliation', { date });
        currentData = recRes.data;
        document.title = `กระทบยอดประจำวัน_${currentData.date || ''} — พิมพ์ A4 BW MOTOR`;
        document.getElementById('toolbar-title').textContent = `ใบสรุปกระทบยอดรับ-จ่ายประจำวัน — ${currentData.date}`;
      }
      renderSheet();
    } catch (err) {
      document.getElementById('print-sheet').innerHTML = `
        <div style="padding:40px; text-align:center; color:#be123c;">
          <strong>ไม่สามารถโหลดรายงานได้</strong><br/>${escapeHtml(err.message)}
        </div>
      `;
    }
    return;
  }

  if (['PNL', 'BALANCE_SHEET', 'EXEC_REPORT'].includes(docType)) {
    try {
      const settingsRes = await api.get('/api/settings');
      shop = settingsRes.data.shopProfile || {};
      if (docType === 'PNL') {
        const repRes = await api.get('/api/ledger/reports/pnl', {
          dateFrom: params.get('dateFrom') || '',
          dateTo: params.get('dateTo') || '',
        });
        currentData = repRes.data;
        document.title = `งบกำไรขาดทุน_${currentData.period?.dateFrom || ''}_${currentData.period?.dateTo || ''} — พิมพ์ A4 BW MOTOR`;
        document.getElementById('toolbar-title').textContent = `งบกำไรขาดทุน (P&L) — ${fmtDate(currentData.period?.dateFrom)} ถึง ${fmtDate(currentData.period?.dateTo)}`;
      } else if (docType === 'BALANCE_SHEET') {
        const repRes = await api.get('/api/ledger/reports/balance-sheet', {
          asOf: params.get('asOf') || '',
        });
        currentData = repRes.data;
        document.title = `งบดุลย่อ_${currentData.asOf || ''} — พิมพ์ A4 BW MOTOR`;
        document.getElementById('toolbar-title').textContent = `งบดุลย่อ / สถานะการเงิน — ณ ${fmtDate(currentData.asOf)}`;
      } else {
        const section = (params.get('section') || 'aging').toLowerCase();
        const repRes = await api.get('/api/ledger/reports/executive', {
          search: params.get('search') || '',
          statusFilter: params.get('statusFilter') || 'ALL',
          condition: params.get('condition') || '',
          saleType: params.get('saleType') || '',
          dateFrom: params.get('dateFrom') || '',
          dateTo: params.get('dateTo') || '',
        });
        currentData = repRes.data;
        const secLabels = {
          aging: 'รายงานรถค้างสต็อก & เงินจม',
          unit_profit: 'รายงานกำไรสุทธิรายคัน',
          finance_ar: 'รายงานไฟแนนซ์ค้างรับ',
          overdue_docs: 'รายงานทะเบียน / โอนเล่มเขียวเกินนัด',
          cash_drawings: 'สรุปกระแสเงินสดและเงินถอนเจ้าของ',
        };
        const label = secLabels[section] || 'รายงานบริหาร';
        document.title = `${label}_${currentData.asOf || ''} — พิมพ์ A4 BW MOTOR`;
        document.getElementById('toolbar-title').textContent = `${label} — ณ ${fmtDate(currentData.asOf)}`;
      }
      renderSheet();
    } catch (err) {
      document.getElementById('print-sheet').innerHTML = `
        <div style="padding:40px; text-align:center; color:#be123c;">
          <strong>ไม่สามารถโหลดรายงานได้</strong><br/>${escapeHtml(err.message)}
        </div>
      `;
    }
    return;
  }

  if (['TAX_INVOICE', 'CREDIT_NOTE'].includes(docType)) {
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
    CREDIT_NOTE: `/api/accounting/${docId}`,
    ACCOUNTING_DOC: `/api/accounting/${docId}`,
    SERVICE_JOB: `/api/service-jobs/${docId}`,
    PART_REQUISITION: `/api/part-requisitions/${docId}`,
    JOURNAL_ENTRY: `/api/ledger/entries/${docId}`,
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
    document.title = `${currentData.docNo || currentData.entryNo || currentData.jobNo || currentData.reqNo || docType} — พิมพ์ A4 BW MOTOR`;
    document.getElementById('toolbar-title').textContent = `เอกสารพิมพ์ A4: ${
      currentData.docNo || currentData.entryNo || currentData.jobNo || currentData.reqNo || ''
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
