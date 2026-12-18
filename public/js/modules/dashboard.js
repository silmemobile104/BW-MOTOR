import { api } from '../api.js';
import {
  escapeHtml,
  fmtMoney,
  fmtInt,
  fmtDate,
  statusBadge,
  DOC_TYPE_LABELS,
} from '../utils/format.js';
import { refreshIcons } from '../utils/ui.js';

export async function renderDashboard(container, { user, navigate, canSeeCosts }) {
  const res = await api.get('/api/dashboard');
  const d = res.data;
  const vs = d.vehicleSummary || {};
  const fin = d.financials || null;

  container.innerHTML = `
    <div class="space-y-6">
      <!-- Top KPI Cards -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="card p-5 cursor-pointer hover:border-blue-300 transition" data-go="vehicles">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-500 uppercase">รถพร้อมขาย (ผ่าน QC แล้ว)</span>
            <span class="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <i data-lucide="bike" class="w-5 h-5"></i>
            </span>
          </div>
          <div class="mt-3 text-3xl font-display font-bold text-slate-900 tabular-nums">${fmtInt(vs.readyForSale)} <span class="text-sm font-normal text-slate-500">คัน</span></div>
          <div class="mt-1.5 text-xs text-slate-500">กำลังเตรียมรถ/รอตรวจรับ: <strong class="text-amber-700 tabular-nums">${fmtInt(vs.inPrep)}</strong> คัน</div>
        </div>

        <div class="card p-5 cursor-pointer hover:border-blue-300 transition" data-go="sales">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-500 uppercase">ติดจอง / รอไฟแนนซ์ / รอปล่อยรถ</span>
            <span class="w-9 h-9 rounded-lg bg-sky-50 text-sky-700 flex items-center justify-center">
              <i data-lucide="file-check-2" class="w-5 h-5"></i>
            </span>
          </div>
          <div class="mt-3 text-3xl font-display font-bold text-slate-900 tabular-nums">${fmtInt((vs.reservedOrFinance || 0) + (vs.readyForDelivery || 0))} <span class="text-sm font-normal text-slate-500">คัน</span></div>
          <div class="mt-1.5 text-xs text-slate-500">พร้อมส่งมอบ (ใบที่ 4): <strong class="text-sky-700 tabular-nums">${fmtInt(vs.readyForDelivery)}</strong> คัน • ส่งมอบแล้ว ${fmtInt(vs.delivered)}</div>
        </div>

        <div class="card p-5 cursor-pointer hover:border-blue-300 transition" data-go="service-jobs">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-500 uppercase">งานศูนย์บริการค้างดำเนินการ</span>
            <span class="w-9 h-9 rounded-lg bg-amber-50 text-amber-700 flex items-center justify-center">
              <i data-lucide="wrench" class="w-5 h-5"></i>
            </span>
          </div>
          <div class="mt-3 text-3xl font-display font-bold text-slate-900 tabular-nums">${fmtInt(d.serviceJobsSummary?.totalActive)} <span class="text-sm font-normal text-slate-500">ใบงาน</span></div>
          <div class="mt-1.5 text-xs text-slate-500">ซ่อม ${fmtInt(d.serviceJobsSummary?.repair)} • แต่ง ${fmtInt(d.serviceJobsSummary?.tuning)} • เคลม ${fmtInt(d.serviceJobsSummary?.claim)}</div>
        </div>

        <div class="card p-5 cursor-pointer hover:border-blue-300 transition" data-go="${
          user.role === 'MANAGEMENT'
            ? 'approvals'
            : ['MECHANIC', 'INVENTORY'].includes(user.role)
            ? 'part-requisitions'
            : 'inspection'
        }">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-500 uppercase">${
              user.role === 'MANAGEMENT'
                ? 'รายการรออนุมัติ (Approval)'
                : ['MECHANIC', 'INVENTORY'].includes(user.role)
                ? 'ใบเบิกอะไหล่รอจ่าย (REQ)'
                : 'ใบเตรียมรถ / QC ค้างตรวจ'
            }</span>
            <span class="w-9 h-9 rounded-lg ${
              (user.role === 'MANAGEMENT' && d.pendingApprovals?.total > 0) ||
              (['MECHANIC', 'INVENTORY'].includes(user.role) && d.pendingRequisitionsCount > 0)
                ? 'bg-rose-50 text-rose-700'
                : 'bg-blue-50 text-blue-700'
            } flex items-center justify-center">
              <i data-lucide="${
                user.role === 'MANAGEMENT'
                  ? 'shield-alert'
                  : ['MECHANIC', 'INVENTORY'].includes(user.role)
                  ? 'clipboard-list'
                  : 'clipboard-check'
              }" class="w-5 h-5"></i>
            </span>
          </div>
          <div class="mt-3 text-3xl font-display font-bold text-slate-900 tabular-nums">${fmtInt(
            user.role === 'MANAGEMENT'
              ? d.pendingApprovals?.total
              : ['MECHANIC', 'INVENTORY'].includes(user.role)
              ? d.pendingRequisitionsCount
              : d.openPrepsCount
          )} <span class="text-sm font-normal text-slate-500">รายการ</span></div>
          <div class="mt-1.5 text-xs text-slate-500">${
            user.role === 'MANAGEMENT'
              ? `ใบที่ 1/PO: ${d.pendingApprovals.appraisals} • ส่วนลด: ${d.pendingApprovals.discounts} • สต็อก: ${d.pendingApprovals.stockAdjusts} • VOID: ${d.pendingApprovals.voidDocs}`
              : ['MECHANIC', 'INVENTORY'].includes(user.role)
              ? `ใบเบิกอะไหล่ที่ฝ่ายช่างส่งให้ฝ่ายสต็อกพิจารณาตัดจ่าย`
              : `ใบตรวจรับและเตรียมรถ (PDI / เก็บงาน / ชุดแต่ง)`
          }</div>
        </div>
      </div>

      ${
        canSeeCosts && fin
          ? `
      <!-- Financial KPI Row (MANAGEMENT & ACCOUNTING ONLY) -->
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="card p-5 border-l-4 border-l-[#1D4ED8]">
          <div class="text-xs font-semibold text-slate-500">ยอดขายรถเดือนนี้ (${fmtInt(fin.monthlyDealsCount)} คัน)</div>
          <div class="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">฿${fmtMoney(fin.monthlyRevenue)}</div>
          <div class="mt-1 text-xs text-emerald-700 font-semibold tabular-nums">กำไรสุทธิโดยประมาณ: ฿${fmtMoney(fin.monthlyProfit)}</div>
        </div>
        <div class="card p-5 border-l-4 border-l-sky-600">
          <div class="text-xs font-semibold text-slate-500">ลูกหนี้ไฟแนนซ์ค้างรับ (AR Finance)</div>
          <div class="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">฿${fmtMoney(fin.arFinanceOutstanding)}</div>
          <div class="mt-1 text-xs text-slate-500">ค้างรับ ${fmtInt(fin.arFinanceCount)} รายการ • เคลมค้างรับ ฿${fmtMoney(fin.arClaimOutstanding)}</div>
        </div>
        <div class="card p-5 border-l-4 border-l-rose-600">
          <div class="text-xs font-semibold text-slate-500">เจ้าหนี้คู่ค้าค้างจ่าย (AP Supplier)</div>
          <div class="mt-2 text-2xl font-display font-bold text-rose-700 tabular-nums">฿${fmtMoney(fin.apSupplierOutstanding)}</div>
          <div class="mt-1 text-xs text-slate-500">รอจ่ายชำระ ${fmtInt(fin.apSupplierCount)} เอกสาร</div>
        </div>
        <div class="card p-5 border-l-4 border-l-slate-700 cursor-pointer hover:border-blue-300 transition" data-go="financial-reports">
          <div class="text-xs font-semibold text-slate-500">มูลค่าต้นทุนรถในสต็อกรวม</div>
          <div class="mt-2 text-2xl font-display font-bold text-slate-900 tabular-nums">฿${fmtMoney(fin.vehicleInventoryValue)}</div>
          <div class="mt-1 text-xs text-slate-500">${fin.ledgerSummary ? `อะไหล่ ฿${fmtMoney(fin.ledgerSummary.partsInventoryValue)} • คลิกดูรายงานเงินจม` : 'รวมต้นทุนซื้อ + อะไหล่/ค่าแรงปรับสภาพ'}</div>
        </div>
      </div>
      ${
        fin.ledgerSummary
          ? `
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div class="card p-3.5 cursor-pointer hover:border-emerald-400 transition" data-go="financial-reports">
          <div class="text-slate-500 font-semibold">เงินสด + เงินฝากธนาคาร (1101/1102)</div>
          <div class="font-display text-lg font-bold text-emerald-700 tabular-nums mt-0.5">฿${fmtMoney(fin.ledgerSummary.totalCash)}</div>
          <div class="text-slate-400 tabular-nums">สด ฿${fmtMoney(fin.ledgerSummary.cash1101)} • ธนาคาร ฿${fmtMoney(fin.ledgerSummary.bank1102)}</div>
        </div>
        <div class="card p-3.5 cursor-pointer hover:border-amber-400 transition" data-go="financial-reports">
          <div class="text-slate-500 font-semibold">เงินจองลูกค้าต้องกันไว้ (2201)</div>
          <div class="font-display text-lg font-bold text-amber-700 tabular-nums mt-0.5">฿${fmtMoney(fin.ledgerSummary.deposits2201)}</div>
          <div class="text-slate-400">ยังไม่รับรู้เป็นรายได้จนกว่าจะส่งมอบ</div>
        </div>
        <div class="card p-3.5 cursor-pointer hover:border-blue-400 transition" data-go="financial-reports">
          <div class="text-slate-500 font-semibold">เงินสดสุทธิใช้ได้จริง (หลังหักเงินจอง)</div>
          <div class="font-display text-lg font-bold ${fin.ledgerSummary.freeCashAfterDeposits >= 0 ? 'text-[#1D4ED8]' : 'text-rose-700'} tabular-nums mt-0.5">฿${fmtMoney(fin.ledgerSummary.freeCashAfterDeposits)}</div>
          <div class="text-slate-400">คลิกดูงบ P&amp;L และงบดุลย่อ</div>
        </div>
        <div class="card p-3.5 cursor-pointer hover:border-purple-400 transition" data-go="financial-reports">
          <div class="text-slate-500 font-semibold">เงินถอนใช้ส่วนตัวสะสม (3201)</div>
          <div class="font-display text-lg font-bold text-purple-700 tabular-nums mt-0.5">฿${fmtMoney(fin.ledgerSummary.ownerDrawings3201)}</div>
          <div class="text-slate-400">แยกออกจากค่าใช้จ่ายร้านในงบ P&amp;L</div>
        </div>
      </div>
      `
          : ''
      }
      `
          : ''
      }

      <!-- Alerts Row: Aging Stock & Low Stock Parts -->
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div class="card overflow-hidden">
          <div class="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/60">
            <div class="flex items-center gap-2">
              <i data-lucide="clock-alert" class="w-4 h-4 text-rose-600"></i>
              <h3 class="font-display text-sm font-semibold text-slate-900">รถค้างสต็อกเกินกำหนด (&ge; ${d.agingThresholdDays} วัน)</h3>
            </div>
            <button type="button" data-go="vehicles" class="text-xs font-semibold text-[#1D4ED8] hover:underline">ดูทั้งหมด</button>
          </div>
          <div class="overflow-x-auto">
            <table class="data-table">
              <thead>
                <tr>
                  <th>รุ่นรถ / สี</th>
                  <th>สภาพ</th>
                  <th class="text-right">ราคาขาย</th>
                  <th class="text-right">ค้างสต็อก</th>
                </tr>
              </thead>
              <tbody>
                ${
                  (d.agingVehicles || []).length
                    ? d.agingVehicles
                        .map(
                          (v) => `
                  <tr>
                    <td>
                      <button type="button" data-veh360="${escapeHtml(String(v._id || ''))}" class="veh-link block text-left">
                        <div class="font-semibold text-slate-800">${escapeHtml(v.brand)} ${escapeHtml(v.modelSnapshot?.modelName || '')}</div>
                        <div class="text-xs text-slate-500 tabular-nums">${escapeHtml(v.vin)} • ${escapeHtml(v.color)}</div>
                      </button>
                    </td>
                    <td>${escapeHtml(DOC_TYPE_LABELS[v.condition] || v.condition)}</td>
                    <td class="text-right tabular-nums font-medium">฿${fmtMoney(v.sellingPrice)}</td>
                    <td class="text-right tabular-nums">
                      <span class="px-2 py-0.5 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200">${v.agingDays} วัน</span>
                    </td>
                  </tr>
                `
                        )
                        .join('')
                    : `<tr><td colspan="4" class="text-center py-8 text-slate-400">ไม่มีรถค้างสต็อกเกินกำหนด</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>

        <div class="card overflow-hidden">
          <div class="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/60">
            <div class="flex items-center gap-2">
              <i data-lucide="package-x" class="w-4 h-4 text-amber-600"></i>
              <h3 class="font-display text-sm font-semibold text-slate-900">อะไหล่ / ชุดแต่ง สต็อกใกล้หมด (ถึงจุดสั่งซื้อ)</h3>
            </div>
            <button type="button" data-go="inventory" class="text-xs font-semibold text-[#1D4ED8] hover:underline">จัดการคลัง</button>
          </div>
          <div class="overflow-x-auto">
            <table class="data-table">
              <thead>
                <tr>
                  <th>รหัส / ชื่อสินค้า</th>
                  <th>หมวดหมู่</th>
                  <th class="text-right">พร้อมขาย</th>
                  <th class="text-right">จุดสั่งซื้อ</th>
                </tr>
              </thead>
              <tbody>
                ${
                  (d.lowStockProducts || []).length
                    ? d.lowStockProducts
                        .map(
                          (p) => `
                  <tr>
                    <td>
                      <div class="font-semibold text-slate-800">${escapeHtml(p.name)}</div>
                      <div class="text-xs text-slate-500 tabular-nums">${escapeHtml(p.sku)}</div>
                    </td>
                    <td>${escapeHtml(DOC_TYPE_LABELS[p.category] || p.category)}</td>
                    <td class="text-right tabular-nums font-bold text-rose-700">${fmtInt(p.sellableQty)} ${escapeHtml(p.unit)}</td>
                    <td class="text-right tabular-nums text-slate-500">${fmtInt(p.reorderPoint)}</td>
                  </tr>
                `
                        )
                        .join('')
                    : `<tr><td colspan="4" class="text-center py-8 text-slate-400">สต็อกทุกรายการอยู่ในระดับปกติ</td></tr>`
                }
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- Recent Sales Deals -->
      <div class="card overflow-hidden">
        <div class="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50/60">
          <h3 class="font-display text-sm font-semibold text-slate-900">รายการจองและขายล่าสุด (ใบที่ 3)</h3>
          <button type="button" data-go="sales" class="text-xs font-semibold text-[#1D4ED8] hover:underline">ไปหน้างานขาย</button>
        </div>
        <div class="overflow-x-auto">
          <table class="data-table">
            <thead>
              <tr>
                <th>เลขที่เอกสาร</th>
                <th>ลูกค้า</th>
                <th>รุ่นรถ</th>
                <th>ประเภท</th>
                <th>ไฟแนนซ์</th>
                <th>ยืนยันรับเงิน (ใบที่ 3)</th>
                <th class="text-right">ราคารถ</th>
                ${canSeeCosts ? '<th class="text-right">กำไรสุทธิ</th>' : ''}
                <th>วันที่</th>
              </tr>
            </thead>
            <tbody>
              ${
                (d.recentDeals || []).length
                  ? d.recentDeals
                      .map(
                        (deal) => `
                <tr>
                  <td class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(deal.docNo)}</td>
                  <td>${escapeHtml(deal.customerName)}</td>
                  <td>${escapeHtml(deal.vehicleLabel)}</td>
                  <td>${escapeHtml(DOC_TYPE_LABELS[deal.saleType] || deal.saleType)}</td>
                  <td>${deal.saleType === 'CASH' ? '<span class="text-xs text-slate-400">เงินสด</span>' : statusBadge(deal.financeStatus)}</td>
                  <td>${statusBadge(deal.settlementStatus)}</td>
                  <td class="text-right tabular-nums font-medium">฿${fmtMoney(deal.vehiclePrice)}</td>
                  ${
                    canSeeCosts
                      ? `<td class="text-right tabular-nums font-semibold ${
                          (deal.netProfit || 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'
                        }">฿${fmtMoney(deal.netProfit)}</td>`
                      : ''
                  }
                  <td class="text-xs text-slate-500 whitespace-nowrap">${fmtDate(deal.createdAt)}</td>
                </tr>
              `
                      )
                      .join('')
                  : `<tr><td colspan="${canSeeCosts ? 9 : 8}" class="text-center py-8 text-slate-400">ยังไม่มีรายการขาย</td></tr>`
              }
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-go]').forEach((el) => {
    el.addEventListener('click', () => navigate(el.dataset.go));
  });
  refreshIcons();
}
