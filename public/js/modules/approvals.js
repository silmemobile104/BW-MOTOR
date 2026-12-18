import { api } from '../api.js';
import {
  escapeHtml,
  fmtMoney,
  fmtInt,
  fmtDate,
  statusBadge,
  DOC_TYPE_LABELS,
  BUCKET_LABELS,
  openPrintWindow,
} from '../utils/format.js';
import { toast, openModal, refreshIcons } from '../utils/ui.js';
import { renderEmptyState } from '../components/uiKit.js';
import { renderVehicleLink } from '../components/tableKit.js';

export async function renderApprovals(container, { onBadgesUpdated } = {}) {
  async function load() {
    const res = await api.get('/api/approvals');
    const { purchases, discounts, stockAdjusts, voidRequests, totalPending } = res.data;
    if (typeof onBadgesUpdated === 'function') {
      onBadgesUpdated({ approvals: totalPending });
    }

    container.innerHTML = `
      <div class="space-y-6">
        <div class="card p-4 flex flex-wrap items-center justify-between gap-4 bg-[#0F172A] text-white">
          <div class="flex items-center gap-3">
            <div class="w-10 h-10 rounded-xl bg-[#1D4ED8] flex items-center justify-center">
              <i data-lucide="shield-check" class="w-5 h-5"></i>
            </div>
            <div>
              <div class="font-display font-semibold text-base">ศูนย์อนุมัติฝ่ายบริหาร (Management Approval Center)</div>
              <div class="text-xs text-slate-300">ตรวจสอบและอนุมัติรายการสำคัญทุกจุด พร้อมบันทึก Audit Log อัตโนมัติ</div>
            </div>
          </div>
          <div class="text-right">
            <div class="text-2xl font-display font-bold tabular-nums">${fmtInt(totalPending)}</div>
            <div class="text-xs text-slate-300">รายการรออนุมัติทั้งหมด</div>
          </div>
        </div>

        <!-- 1. Pending Doc 1 & POs -->
        <div class="card overflow-hidden">
          <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h3 class="font-display text-sm font-semibold text-slate-900">1. ใบประเมินรับซื้อมือ 2 (ใบที่ 1) และใบสั่งซื้อ PO (${purchases.length})</h3>
          </div>
          <div class="overflow-x-auto">
            <table class="data-table">
              <thead>
                <tr>
                  <th>เลขที่เอกสาร</th>
                  <th>ประเภท</th>
                  <th>รายละเอียดรถ / สินค้า</th>
                  <th class="text-right">งบซ่อมประเมิน</th>
                  <th class="text-right">ยอดขออนุมัติ</th>
                  <th>ผู้เสนอ</th>
                  <th class="text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                ${
                  purchases.length
                    ? purchases
                        .map(
                          (p) => `
                  <tr>
                    <td class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(p.docNo)}</td>
                    <td>${escapeHtml(DOC_TYPE_LABELS[p.docType] || p.docType)}</td>
                    <td>
                      ${
                        p.docType === 'USED_APPRAISAL'
                          ? `<div class="font-semibold">${escapeHtml(p.vehicleInfo?.brand)} ${escapeHtml(p.vehicleInfo?.modelName)} (${escapeHtml(p.vehicleInfo?.color)})</div>
                             <div class="text-xs text-slate-500">ทะเบียน: ${escapeHtml(p.vehicleInfo?.licensePlate || '-')} • ไมล์: ${fmtInt(p.vehicleInfo?.mileage)} กม. • ตรวจสภาพ: ${p.inspectionCompleted ? '<span class="text-emerald-700 font-semibold">ตรวจแล้ว</span>' : '<span class="text-amber-700">รอตรวจ</span>'}</div>`
                          : `<div class="font-semibold">${escapeHtml(p.supplierId?.name || '-')}</div>
                             <div class="text-xs text-slate-500">${(p.items || []).map((i) => `${i.name} x${i.qty}`).join(', ')}</div>`
                      }
                    </td>
                    <td class="text-right tabular-nums">${p.docType === 'USED_APPRAISAL' ? '฿' + fmtMoney(p.estimatedReconCost) : '-'}</td>
                    <td class="text-right tabular-nums font-bold text-slate-900">฿${fmtMoney(p.totalAmount)}</td>
                    <td class="text-xs text-slate-600">${escapeHtml(p.createdBy?.fullName || '-')}</td>
                    <td class="text-right whitespace-nowrap space-x-1">
                      <button type="button" data-print-apr="${p._id}" class="btn-secondary btn-sm">พิมพ์ A4</button>
                      <button type="button" data-decide-purchase="${p._id}" data-docno="${escapeHtml(p.docNo)}" data-price="${p.totalAmount}" data-recon="${p.estimatedReconCost || 0}" data-sell="${p.vehicleInfo?.expectedSellingPrice || 0}" data-type="${p.docType}" class="btn-primary btn-sm">พิจารณาอนุมัติ</button>
                    </td>
                  </tr>
                `
                        )
                        .join('')
                    : `<tr><td colspan="7" class="p-0">${renderEmptyState({ icon: 'check-circle-2', title: 'ไม่มีใบประเมินหรือ PO รออนุมัติ', compact: true })}</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>

        <!-- 2. Special Discounts -->
        <div class="card overflow-hidden">
          <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
            <h3 class="font-display text-sm font-semibold text-slate-900">2. คำขออนุมัติส่วนลดพิเศษการขายรถ (${discounts.length})</h3>
          </div>
          <div class="overflow-x-auto">
            <table class="data-table">
              <thead>
                <tr>
                  <th>เลขที่ใบขาย</th>
                  <th>ลูกค้า / รุ่นรถ</th>
                  <th>เหตุผลขอส่วนลด</th>
                  <th class="text-right">ราคารถ</th>
                  <th class="text-right">ส่วนลดที่ขอ</th>
                  <th class="text-right">กำไรสุทธิหลังลด</th>
                  <th class="text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                ${
                  discounts.length
                    ? discounts
                        .map(
                          (deal) => `
                  <tr>
                    <td class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(deal.docNo)}</td>
                    <td>
                      <div class="font-semibold text-slate-900">${escapeHtml(deal.customerId?.fullName)}</div>
                      ${deal.vehicleId ? renderVehicleLink(deal.vehicleId, { showCondition: false }) : ''}
                    </td>
                    <td class="text-sm text-slate-700">${escapeHtml(deal.discountReason || '-')}</td>
                    <td class="text-right tabular-nums">฿${fmtMoney(deal.vehiclePrice)}</td>
                    <td class="text-right tabular-nums font-bold text-rose-700">-฿${fmtMoney(deal.discountAmount)}</td>
                    <td class="text-right tabular-nums font-bold text-emerald-700">฿${fmtMoney(deal.costingSnapshot?.netProfit)}</td>
                    <td class="text-right whitespace-nowrap space-x-1">
                      <button type="button" data-approve-discount="${deal._id}" data-decision="APPROVED" class="btn-primary btn-sm">อนุมัติ</button>
                      <button type="button" data-approve-discount="${deal._id}" data-decision="REJECTED" class="btn-outline-danger btn-sm">ไม่อนุมัติ</button>
                    </td>
                  </tr>
                `
                        )
                        .join('')
                    : `<tr><td colspan="7" class="p-0">${renderEmptyState({ icon: 'check-circle-2', title: 'ไม่มีรายการขอส่วนลดรออนุมัติ', compact: true })}</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>

        <!-- 3. Stock Audit Adjustments -->
        <div class="card overflow-hidden">
          <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
            <h3 class="font-display text-sm font-semibold text-slate-900">3. คำขอปรับยอดตรวจนับสต็อก (${stockAdjusts.length})</h3>
          </div>
          <div class="overflow-x-auto">
            <table class="data-table">
              <thead>
                <tr>
                  <th>เลขที่คำขอ</th>
                  <th>สินค้า (SKU)</th>
                  <th>คลัง</th>
                  <th class="text-right">ยอดปรับเปลี่ยน</th>
                  <th class="text-right">มูลค่าต้นทุนกระทบ</th>
                  <th>เหตุผล</th>
                  <th>ผู้ยื่นคำขอ</th>
                  <th class="text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                ${
                  stockAdjusts.length
                    ? stockAdjusts
                        .map(
                          (m) => `
                  <tr>
                    <td class="font-semibold tabular-nums">${escapeHtml(m.docNo || '-')}</td>
                    <td>
                      <div class="font-semibold">${escapeHtml(m.productId?.name)}</div>
                      <div class="text-xs text-slate-500 tabular-nums">${escapeHtml(m.productId?.sku)}</div>
                    </td>
                    <td>${escapeHtml(BUCKET_LABELS[m.bucket] || m.bucket)}</td>
                    <td class="text-right tabular-nums font-bold ${m.qtyChange > 0 ? 'text-emerald-700' : 'text-rose-700'}">${m.qtyChange > 0 ? '+' : ''}${fmtInt(m.qtyChange)} ${escapeHtml(m.productId?.unit || '')}</td>
                    <td class="text-right tabular-nums">฿${fmtMoney(Math.abs(m.qtyChange) * (m.unitCost || 0))}</td>
                    <td class="text-xs text-slate-700 max-w-xs">${escapeHtml(m.note)}</td>
                    <td class="text-xs text-slate-600">${escapeHtml(m.performedBy?.fullName || '-')}</td>
                    <td class="text-right whitespace-nowrap space-x-1">
                      <button type="button" data-approve-stock="${m._id}" data-decision="APPROVED" class="btn-primary btn-sm">อนุมัติ</button>
                      <button type="button" data-approve-stock="${m._id}" data-decision="REJECTED" class="btn-outline-danger btn-sm">ไม่อนุมัติ</button>
                    </td>
                  </tr>
                `
                        )
                        .join('')
                    : `<tr><td colspan="8" class="p-0">${renderEmptyState({ icon: 'check-circle-2', title: 'ไม่มีคำขอปรับยอดสต็อกรออนุมัติ', compact: true })}</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>

        <!-- 4. Void Accounting Doc Requests -->
        <div class="card overflow-hidden">
          <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
            <h3 class="font-display text-sm font-semibold text-slate-900">4. คำขอยกเลิกเอกสารการเงิน (VOID Request) (${voidRequests.length})</h3>
          </div>
          <div class="overflow-x-auto">
            <table class="data-table">
              <thead>
                <tr>
                  <th>เลขที่เอกสาร</th>
                  <th>ประเภท</th>
                  <th>ชื่อคู่ค้า/ลูกค้า</th>
                  <th class="text-right">ยอดเงินรวม</th>
                  <th>เหตุผลขอยกเลิก</th>
                  <th>ผู้ส่งคำขอ</th>
                  <th class="text-right">จัดการ</th>
                </tr>
              </thead>
              <tbody>
                ${
                  voidRequests.length
                    ? voidRequests
                        .map(
                          (doc) => `
                  <tr>
                    <td class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(doc.docNo)}</td>
                    <td>${escapeHtml(DOC_TYPE_LABELS[doc.docType] || doc.docType)}</td>
                    <td>${escapeHtml(doc.partyName)}</td>
                    <td class="text-right tabular-nums font-semibold">฿${fmtMoney(doc.grandTotal)}</td>
                    <td class="text-xs text-rose-700">${escapeHtml(doc.voidRequest?.reason)}</td>
                    <td class="text-xs text-slate-600">${escapeHtml(doc.voidRequest?.requestedBy?.fullName || '-')} (${fmtDate(doc.voidRequest?.requestedAt)})</td>
                    <td class="text-right whitespace-nowrap space-x-1">
                      <button type="button" data-approve-void="${doc._id}" data-decision="APPROVED" class="btn-outline-danger btn-sm">อนุมัติ VOID</button>
                      <button type="button" data-approve-void="${doc._id}" data-decision="REJECTED" class="btn-secondary btn-sm">ปฏิเสธ</button>
                    </td>
                  </tr>
                `
                        )
                        .join('')
                    : `<tr><td colspan="7" class="p-0">${renderEmptyState({ icon: 'check-circle-2', title: 'ไม่มีคำขอยกเลิกเอกสารการเงินค้างพิจารณา', compact: true })}</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>
    `;

    container.querySelectorAll('[data-print-apr]').forEach((btn) => {
      btn.onclick = () => openPrintWindow('APPRAISAL', btn.dataset.printApr);
    });

    container.querySelectorAll('[data-decide-purchase]').forEach((btn) => {
      btn.onclick = () => {
        const { decidePurchase, docno, price, recon, sell, type } = btn.dataset;
        const reconNum = Number(recon || 0);
        const sellNum = Number(sell || 0);
        openModal({
          title: `พิจารณาอนุมัติเอกสาร ${docno}`,
          size: type === 'USED_APPRAISAL' ? 'md' : 'sm',
          bodyHtml: `
            <form id="decide-apr-form" class="space-y-4">
              ${
                type === 'USED_APPRAISAL'
                  ? `<div class="grid grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
                      <div class="space-y-1">
                        <div class="text-slate-400">ฝั่งต้นทุนคาดการณ์</div>
                        <div>งบซ่อมประเมิน: <strong class="tabular-nums text-slate-800">฿${fmtMoney(reconNum)}</strong></div>
                        <div>รวมต้นทุน: <strong id="apr-est-cost" class="tabular-nums text-slate-900">฿${fmtMoney(Number(price) + reconNum)}</strong></div>
                      </div>
                      <div class="space-y-1 border-l border-slate-200 pl-3">
                        <div class="text-slate-400">ฝั่งราคาขายคาดการณ์</div>
                        <div>ราคาตั้งขาย: <strong class="tabular-nums text-slate-800">${sellNum > 0 ? `฿${fmtMoney(sellNum)}` : 'ยังไม่ระบุ'}</strong></div>
                        <div>กำไรเบื้องต้น: <strong id="apr-est-margin" class="tabular-nums text-emerald-700">-</strong></div>
                      </div>
                    </div>
                    <div>
                      <label class="form-label">ราคาอนุมัติรับซื้อจริง (บาท)</label>
                      <input type="number" id="apr-approved-price" name="approvedPrice" value="${price}" min="0" step="100" required class="input-field tabular-nums" />
                     </div>`
                  : `<div class="p-3 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-600">ยอดสั่งซื้อรวม: <strong class="text-slate-900 tabular-nums">฿${fmtMoney(price)}</strong></div>`
              }
              <div>
                <label class="form-label">หมายเหตุการอนุมัติ / เหตุผล</label>
                <textarea name="note" rows="3" class="input-field" placeholder="ระบุหมายเหตุ (ถ้ามี)"></textarea>
              </div>
              <div class="flex gap-2 pt-2">
                <button type="button" data-act="APPROVED" class="btn-primary flex-1">อนุมัติ</button>
                <button type="button" data-act="REJECTED" class="btn-outline-danger flex-1">ไม่อนุมัติ</button>
              </div>
            </form>
          `,
          onMount(overlay, close) {
            const priceInp = overlay.querySelector('#apr-approved-price');
            const updateMargin = () => {
              if (!priceInp) return;
              const pVal = Number(priceInp.value || 0);
              const totalC = pVal + reconNum;
              const costEl = overlay.querySelector('#apr-est-cost');
              const marginEl = overlay.querySelector('#apr-est-margin');
              if (costEl) costEl.textContent = `฿${fmtMoney(totalC)}`;
              if (marginEl) {
                if (sellNum > 0) {
                  const m = sellNum - totalC;
                  marginEl.textContent = `${m >= 0 ? '+' : ''}฿${fmtMoney(m)}`;
                  marginEl.className = `tabular-nums font-bold ${m >= 0 ? 'text-emerald-700' : 'text-rose-700'}`;
                } else {
                  marginEl.textContent = '-';
                }
              }
            };
            priceInp?.addEventListener('input', updateMargin);
            updateMargin();

            overlay.querySelectorAll('[data-act]').forEach((actBtn) => {
              actBtn.onclick = async () => {
                const fd = new FormData(overlay.querySelector('#decide-apr-form'));
                const body = {
                  decision: actBtn.dataset.act,
                  note: fd.get('note') || '',
                };
                if (fd.get('approvedPrice') !== null) {
                  body.approvedPrice = Number(fd.get('approvedPrice'));
                }
                try {
                  const r = await api.put(`/api/approvals/purchases/${decidePurchase}`, body);
                  toast(r.message);
                  close();
                  load();
                } catch (err) {
                  toast(err.message, 'error');
                }
              };
            });
          },
        });
      };
    });

    container.querySelectorAll('[data-approve-discount]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const r = await api.put(`/api/approvals/discounts/${btn.dataset.approveDiscount}`, {
            decision: btn.dataset.decision,
          });
          toast(r.message);
          load();
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    });

    container.querySelectorAll('[data-approve-stock]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const r = await api.put(`/api/approvals/stock-adjusts/${btn.dataset.approveStock}`, {
            decision: btn.dataset.decision,
          });
          toast(r.message);
          load();
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    });

    container.querySelectorAll('[data-approve-void]').forEach((btn) => {
      btn.onclick = async () => {
        try {
          const r = await api.put(`/api/approvals/void-docs/${btn.dataset.approveVoid}`, {
            decision: btn.dataset.decision,
          });
          toast(r.message);
          load();
        } catch (err) {
          toast(err.message, 'error');
        }
      };
    });

    refreshIcons();
  }

  await load();
}
