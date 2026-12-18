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
import { refreshIcons, openLightbox } from '../utils/ui.js';
import { openDrawer } from './drawer.js';
import { renderWorkflowStepper, renderLockChecklist } from './stepper.js';
import { renderEmptyState, friendlyErrorMessage } from './uiKit.js';

const REG_LABELS = {
  PENDING_DOC: 'รอเอกสาร / ยังไม่ยื่น',
  AT_DLT: 'อยู่ระหว่างดำเนินการที่ขนส่ง',
  REGISTERED: 'จดทะเบียนแล้ว',
  TRANSFER_IN_PROGRESS: 'กำลังโอนกรรมสิทธิ์',
  COMPLETED: 'เสร็จสิ้น (เรียบร้อย)',
};

const GREENBOOK_LABELS = {
  NOT_RECEIVED: 'ยังไม่ได้รับเล่ม',
  IN_SAFE: 'เก็บอยู่ในตู้เซฟร้าน',
  AT_FINANCE: 'ส่งอยู่บริษัทไฟแนนซ์',
  AT_DLT: 'ส่งอยู่กรมการขนส่ง',
  HANDED_TO_CUSTOMER: 'ส่งมอบให้ลูกค้าแล้ว',
};

/**
 * Vehicle 360° Slide-Over Drawer (700px).
 * Loads GET /api/vehicles/:id/overview and displays Overview + 5-step Stepper +
 * Delivery Lock Checklist, Related Documents, Photos (Lightbox), and Cost/Profit (MANAGEMENT/ACCOUNTING only).
 */
export async function openVehicle360(vehicleId, { navigate, allowedMenus = [], canSeeCosts = false } = {}) {
  if (!vehicleId) return;
  const has = (m) => !allowedMenus.length || allowedMenus.includes(m);

  const drawer = openDrawer({
    title: 'กำลังโหลดข้อมูลรถ...',
    subtitle: 'Vehicle 360° Overview',
    width: '700px',
    dirtyGuard: false,
    bodyHtml: `
      <div class="space-y-4">
        <div class="skeleton h-40 w-full rounded-xl"></div>
        <div class="skeleton h-16 w-full rounded-xl"></div>
        <div class="grid grid-cols-2 gap-3">
          <div class="skeleton h-14 rounded-lg"></div>
          <div class="skeleton h-14 rounded-lg"></div>
        </div>
      </div>
    `,
    footerHtml: `<button type="button" data-close-drawer class="btn-secondary">ปิดหน้าต่าง</button>`,
  });

  let data;
  try {
    const res = await api.get(`/api/vehicles/${encodeURIComponent(vehicleId)}/overview`);
    data = res.data;
  } catch (err) {
    drawer.setTitle('ไม่สามารถโหลดข้อมูลรถได้');
    drawer.bodyEl.innerHTML = renderEmptyState({
      icon: 'alert-circle',
      title: 'เกิดข้อผิดพลาดในการดึงข้อมูล',
      subtitle: friendlyErrorMessage(err),
    });
    refreshIcons();
    return;
  }

  const v = data.vehicle;
  const title = [v.brand, v.modelSnapshot?.modelName, v.modelSnapshot?.subModel].filter(Boolean).join(' ');
  const condLabel = v.condition === 'NEW' ? 'รถมือ 1' : 'รถมือ 2';
  const plate = v.licensePlate ? `${v.licensePlate}${v.licenseProvince ? ` (${v.licenseProvince})` : ''}` : 'ยังไม่จดทะเบียน';
  drawer.setTitle(`${title} • ${v.color || '-'}`, `${condLabel} • ปี ${v.year || '-'} • ทะเบียน ${plate} • VIN ${v.vin}`);

  const showProfitTab = Boolean(data.canSeeProfit && data.costBreakdown && canSeeCosts);
  const tabs = [
    { id: 'overview', label: 'ภาพรวม & ขั้นตอน', icon: 'info' },
    { id: 'docs', label: 'เอกสารที่เกี่ยวข้อง', icon: 'file-text' },
    { id: 'photos', label: `รูปภาพ (${(data.photos || []).length})`, icon: 'image' },
    ...(showProfitTab ? [{ id: 'cost', label: 'ต้นทุน & กำไร', icon: 'calculator' }] : []),
  ];
  let activeTab = 'overview';

  // Determine the single best Next Action button for this vehicle based on status & permissions
  let nextAction = null;
  const activeDeal = data.documents?.activeDeal;
  if (data.deliveryLocks?.eligible && has('deliveries')) {
    nextAction = { label: 'ไปหน้าส่งมอบรถ (ใบที่ 4)', icon: 'key', route: 'deliveries' };
  } else if (v.status === 'IN_PREP' && has('inspection')) {
    nextAction = { label: 'ไปหน้าตรวจสภาพ & QC (ใบที่ 2)', icon: 'clipboard-check', route: 'inspection' };
  } else if (v.status === 'READY_FOR_SALE' && has('sales')) {
    nextAction = { label: 'ไปหน้าขาย & เปิดใบจอง', icon: 'badge-dollar-sign', route: 'sales' };
  } else if (activeDeal && activeDeal.status === 'ACTIVE' && activeDeal.settlementStatus === 'PENDING' && has('accounting')) {
    nextAction = { label: 'ตรวจสอบรับเงิน (ใบที่ 3)', icon: 'check-circle-2', route: 'accounting', routeParams: { initialTab: 'deals_verify', search: activeDeal.docNo } };
  } else if (activeDeal && activeDeal.status === 'ACTIVE' && has('sales')) {
    nextAction = { label: 'ดูดีลขาย & ไฟแนนซ์', icon: 'badge-dollar-sign', route: 'sales', routeParams: { search: activeDeal.docNo } };
  } else if (has('vehicles')) {
    nextAction = { label: 'เปิดในคลังรถจักรยานยนต์', icon: 'bike', route: 'vehicles', routeParams: { search: v.vin } };
  }

  drawer.setFooter(`
    <button type="button" data-close-drawer class="btn-secondary">ปิด</button>
    ${
      nextAction
        ? `<button type="button" id="v360-next-action" class="btn-primary">
            <i data-lucide="${escapeHtml(nextAction.icon)}" class="w-4 h-4"></i>
            <span>${escapeHtml(nextAction.label)}</span>
          </button>`
        : ''
    }
  `);

  drawer.footerEl.querySelector('#v360-next-action')?.addEventListener('click', () => {
    drawer.close();
    if (typeof navigate === 'function') navigate(nextAction.route, nextAction.routeParams || {});
  });

  const renderOverviewTab = () => {
    const cover = (v.photos && v.photos[0]) || (data.photos && data.photos[0]) || null;
    const isAging =
      ['READY_FOR_SALE', 'IN_PREP', 'WAIT_RECEIVING'].includes(v.status) &&
      Number(v.agingDays || 0) >= Number(v.agingThresholdDays || 45);

    return `
      <div class="space-y-5">
        <!-- Hero summary -->
        <div class="flex flex-col sm:flex-row gap-4 p-4 rounded-xl border border-slate-200 bg-slate-50/60">
          <div class="w-full sm:w-44 h-32 rounded-lg overflow-hidden bg-slate-200/70 border border-slate-200 shrink-0 flex items-center justify-center relative">
            ${
              cover
                ? `<button type="button" data-v360-photo="0" class="w-full h-full group cursor-pointer">
                    <img src="/api/files/${encodeURIComponent(cover.fileId)}" alt="${escapeHtml(title)}"
                      class="w-full h-full object-cover group-hover:scale-105 transition" />
                  </button>`
                : `<div class="text-center text-slate-400 text-xs flex flex-col items-center gap-1">
                    <i data-lucide="bike" class="w-7 h-7"></i><span>ยังไม่มีรูปรถ</span>
                  </div>`
            }
          </div>
          <div class="flex-1 min-w-0 space-y-2">
            <div class="flex flex-wrap items-center gap-2">
              ${statusBadge(v.status)}
              <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-white border border-slate-200 text-slate-700">${escapeHtml(condLabel)}</span>
              ${
                v.status !== 'DELIVERED' && v.status !== 'CANCELLED'
                  ? `<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold tabular-nums ${
                      isAging ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-white text-slate-600 border border-slate-200'
                    }">จอด ${fmtInt(v.agingDays)} วัน</span>`
                  : ''
              }
            </div>
            <div class="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs pt-1">
              <div><span class="text-slate-400 block">เลขตัวถัง (VIN)</span><span class="font-mono font-semibold text-slate-800 break-all">${escapeHtml(v.vin)}</span></div>
              <div><span class="text-slate-400 block">เลขเครื่องยนต์</span><span class="font-mono font-semibold text-slate-800 break-all">${escapeHtml(v.engineNo || '-')}</span></div>
              <div><span class="text-slate-400 block">ป้ายทะเบียน</span><span class="font-semibold text-slate-800">${escapeHtml(plate)}</span></div>
              <div><span class="text-slate-400 block">เลขไมล์ / ปี</span><span class="font-semibold text-slate-800 tabular-nums">${fmtInt(v.mileage)} กม. • ปี ${escapeHtml(String(v.year || '-'))}</span></div>
              <div><span class="text-slate-400 block">ราคาตั้งขาย</span><span class="font-display font-bold text-[#1D4ED8] text-sm tabular-nums">${v.sellingPrice > 0 ? `฿${fmtMoney(v.sellingPrice)}` : '-'}</span></div>
              <div><span class="text-slate-400 block">วันที่รับเข้าคลัง</span><span class="font-medium text-slate-700 tabular-nums">${escapeHtml(fmtDate(v.receivedAt || v.createdAt))}</span></div>
            </div>
          </div>
        </div>

        <!-- 5-Step Workflow Stepper -->
        <div class="p-4 rounded-xl border border-slate-200 bg-white">
          <div class="text-xs font-semibold text-slate-600 mb-3 flex items-center gap-1.5">
            <i data-lucide="git-commit-horizontal" class="w-4 h-4 text-[#1D4ED8]"></i>
            ความคืบหน้าวงจรรถ (5 ขั้นตอน)
          </div>
          ${renderWorkflowStepper(data.steps)}
        </div>

        <!-- Delivery Lock Checklist (when an active deal exists) -->
        ${data.deliveryLocks ? renderLockChecklist({ ...data.deliveryLocks, title: `เงื่อนไขส่งมอบ (${data.deliveryLocks.dealDocNo})` }) : ''}

        <!-- Active Deal Snapshot -->
        ${
          activeDeal
            ? `<div class="p-4 rounded-xl border border-slate-200 bg-white space-y-2">
                <div class="flex items-center justify-between gap-2">
                  <div class="text-xs font-semibold text-slate-700">ดีลขายล่าสุด: <span class="font-mono text-slate-900">${escapeHtml(activeDeal.docNo)}</span></div>
                  ${statusBadge(activeDeal.settlementStatus === 'PAYMENT_VERIFIED' ? 'PAYMENT_VERIFIED' : activeDeal.status)}
                </div>
                <div class="grid grid-cols-2 gap-3 text-xs">
                  <div><span class="text-slate-400 block">ลูกค้า</span><span class="font-semibold text-slate-800">${escapeHtml(activeDeal.customerName || '-')}</span>${activeDeal.customerPhone ? ` <span class="text-slate-500">(${escapeHtml(activeDeal.customerPhone)})</span>` : ''}</div>
                  <div><span class="text-slate-400 block">รูปแบบชำระ</span><span class="font-semibold text-slate-800">${activeDeal.saleType === 'CASH' ? 'เงินสด' : `ผ่อน ${escapeHtml(activeDeal.financeCompanyName || 'ไฟแนนซ์')}`}</span></div>
                  <div><span class="text-slate-400 block">ราคารถในดีล</span><span class="font-semibold text-slate-800 tabular-nums">฿${fmtMoney(activeDeal.vehiclePrice)}</span></div>
                  ${
                    activeDeal.saleType === 'FINANCE'
                      ? `<div><span class="text-slate-400 block">ค่างวด</span><span class="font-semibold text-slate-800 tabular-nums">฿${fmtMoney(activeDeal.monthlyPayment)} × ${fmtInt(activeDeal.termMonths)} งวด</span></div>`
                      : `<div><span class="text-slate-400 block">พนักงานขาย</span><span class="font-medium text-slate-700">${escapeHtml(activeDeal.salesPersonName || '-')}</span></div>`
                  }
                </div>
              </div>`
            : ''
        }

        <!-- Registration & Green Book -->
        <div class="p-4 rounded-xl border border-slate-200 bg-white">
          <div class="text-xs font-semibold text-slate-700 mb-2.5 flex items-center gap-1.5">
            <i data-lucide="book-open" class="w-4 h-4 text-slate-500"></i>
            สถานะทะเบียน เล่มเขียว และ พ.ร.บ.
          </div>
          <div class="grid grid-cols-2 gap-3 text-xs">
            <div class="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
              <span class="text-slate-400 block">สถานะทะเบียน</span>
              <span class="font-semibold text-slate-800 mt-0.5 block">${escapeHtml(REG_LABELS[v.docsTracking?.registrationStatus] || v.docsTracking?.registrationStatus || '-')}</span>
            </div>
            <div class="p-2.5 rounded-lg bg-slate-50 border border-slate-100">
              <span class="text-slate-400 block">ตำแหน่งเล่มเขียว</span>
              <span class="font-semibold text-slate-800 mt-0.5 block">${escapeHtml(GREENBOOK_LABELS[v.docsTracking?.greenBookLocation] || v.docsTracking?.greenBookLocation || '-')}</span>
            </div>
            <div><span class="text-slate-400">วันหมดอายุ พ.ร.บ.:</span> <span class="font-medium text-slate-700 tabular-nums">${escapeHtml(fmtDate(v.docsTracking?.prbExpiry))}</span></div>
            <div><span class="text-slate-400">ประกันรถหาย:</span> <span class="font-medium text-slate-700 tabular-nums">${escapeHtml(fmtDate(v.docsTracking?.theftInsuranceExpiry))}</span></div>
          </div>
          ${v.docsTracking?.note ? `<div class="mt-2 text-xs text-slate-500 bg-slate-50 rounded-lg px-3 py-1.5">หมายเหตุ: ${escapeHtml(v.docsTracking.note)}</div>` : ''}
        </div>
      </div>
    `;
  };

  const renderDocRow = ({ docNo, title: t, sub, status, printBtn = '' }) => `
    <div class="px-4 py-3 flex items-center justify-between gap-3 border-b border-slate-100 last:border-b-0">
      <div class="min-w-0">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="font-mono text-xs font-bold text-slate-900">${escapeHtml(docNo)}</span>
          <span class="text-sm font-medium text-slate-800 truncate">${escapeHtml(t)}</span>
        </div>
        ${sub ? `<div class="text-xs text-slate-500 mt-0.5 truncate">${escapeHtml(sub)}</div>` : ''}
      </div>
      <div class="flex items-center gap-2 shrink-0">
        ${status ? statusBadge(status) : ''}
        ${printBtn}
      </div>
    </div>
  `;

  const renderDocsTab = () => {
    const docs = data.documents || {};
    const rows = [];
    if (docs.appraisal) {
      rows.push(
        renderDocRow({
          docNo: docs.appraisal.docNo,
          title: DOC_TYPE_LABELS[docs.appraisal.docType] || 'เอกสารใบที่ 1',
          sub: `${docs.appraisal.supplierName || ''} • ${fmtDate(docs.appraisal.createdAt)}`,
          status: docs.appraisal.approvalStatus,
          printBtn: `<button type="button" data-p-type="APPRAISAL" data-p-id="${escapeHtml(docs.appraisal._id)}" class="btn-secondary btn-sm"><i data-lucide="printer" class="w-3.5 h-3.5"></i>พิมพ์</button>`,
        })
      );
    }
    for (const pr of docs.preps || []) {
      rows.push(
        renderDocRow({
          docNo: pr.docNo,
          title: DOC_TYPE_LABELS[pr.prepType] || 'ใบเตรียมรถ (ใบที่ 2)',
          sub: `เบิกอะไหล่ ${fmtInt(pr.issuedPartsCount)} รายการ${pr.inspectedByName ? ` • ผู้ตรวจ: ${pr.inspectedByName}` : ''}`,
          status: pr.qcStatus,
          printBtn: `<button type="button" data-p-type="PREP" data-p-id="${escapeHtml(pr._id)}" class="btn-secondary btn-sm"><i data-lucide="printer" class="w-3.5 h-3.5"></i>พิมพ์</button>`,
        })
      );
    }
    for (const dl of docs.deals || []) {
      rows.push(
        renderDocRow({
          docNo: dl.docNo,
          title: 'ใบจอง / การรับเงิน (ใบที่ 3)',
          sub: `${dl.customerName || '-'} • ${dl.saleType === 'CASH' ? 'เงินสด' : 'ผ่อนไฟแนนซ์'} • ${fmtDate(dl.createdAt)}`,
          status: dl.settlementStatus === 'PAYMENT_VERIFIED' ? 'PAYMENT_VERIFIED' : dl.status,
          printBtn: `<button type="button" data-p-type="SETTLEMENT" data-p-id="${escapeHtml(dl._id)}" class="btn-secondary btn-sm"><i data-lucide="printer" class="w-3.5 h-3.5"></i>พิมพ์</button>`,
        })
      );
    }
    if (docs.delivery) {
      rows.push(
        renderDocRow({
          docNo: docs.delivery.docNo,
          title: 'ใบส่งมอบรถ (ใบที่ 4)',
          sub: `ผู้รับรถ: ${docs.delivery.receiverName || '-'} • ${fmtDate(docs.delivery.deliveryDate)}`,
          status: docs.delivery.confirmed ? 'COMPLETED' : 'PENDING',
          printBtn: `<button type="button" data-p-type="DELIVERY" data-p-id="${escapeHtml(docs.delivery._id)}" class="btn-secondary btn-sm"><i data-lucide="printer" class="w-3.5 h-3.5"></i>พิมพ์</button>`,
        })
      );
    }
    for (const ac of docs.accountingDocs || []) {
      const pType = ac.docType === 'PAYMENT_VOUCHER' ? 'PAYMENT_VOUCHER' : 'TAX_INVOICE';
      rows.push(
        renderDocRow({
          docNo: ac.docNo,
          title: DOC_TYPE_LABELS[ac.docType] || ac.docType,
          sub: `${ac.partyName || '-'}${ac.grandTotal !== undefined ? ` • ฿${fmtMoney(ac.grandTotal)}` : ''}`,
          status: ac.status,
          printBtn: `<button type="button" data-p-type="${pType}" data-p-id="${escapeHtml(ac._id)}" class="btn-secondary btn-sm"><i data-lucide="printer" class="w-3.5 h-3.5"></i>พิมพ์</button>`,
        })
      );
    }

    const contractRefId = docs.delivery?._id || (docs.appraisal?.docType === 'USED_APPRAISAL' ? docs.appraisal._id : '');
    const contractSource = docs.delivery?._id ? 'source=DELIVERY' : docs.appraisal?._id ? 'source=PURCHASE' : '';

    return `
      <div class="space-y-4">
        <div class="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div class="px-4 py-2.5 bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
            เอกสารในระบบ (ใบที่ 1–4 และใบกำกับภาษี)
          </div>
          ${rows.length ? rows.join('') : renderEmptyState({ title: 'ยังไม่มีเอกสารเชื่อมโยง', compact: true })}
        </div>

        <div class="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
          <div class="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
            <i data-lucide="file-signature" class="w-4 h-4 text-slate-500"></i>
            พิมพ์ชุดสัญญาซื้อขาย &amp; แบบคำขอโอน (A4 ลงนามจริง)
          </div>
          <div class="flex flex-wrap gap-2">
            <button type="button" data-p-type="BLANK_SALE_CONTRACT" data-p-id="${escapeHtml(contractRefId)}" data-p-extra="${escapeHtml(contractSource)}" class="btn-secondary btn-sm">
              <i data-lucide="printer" class="w-3.5 h-3.5"></i>สัญญาซื้อขาย (1 ฉบับ)
            </button>
            <button type="button" data-p-type="BLANK_SALE_CONTRACT" data-p-id="${escapeHtml(contractRefId)}" data-p-extra="${escapeHtml(contractSource ? `${contractSource}&copies=2` : 'copies=2')}" class="btn-secondary btn-sm">
              <i data-lucide="copy" class="w-3.5 h-3.5"></i>สัญญาซื้อขาย (2 ฉบับ ผู้ซื้อ/ผู้ขาย)
            </button>
            <button type="button" data-p-type="BLANK_DLT_TRANSFER" data-p-id="${escapeHtml(contractRefId)}" data-p-extra="${escapeHtml(contractSource)}" class="btn-secondary btn-sm">
              <i data-lucide="printer" class="w-3.5 h-3.5"></i>แบบคำขอโอน (ขส.บ. 10)
            </button>
          </div>
        </div>
      </div>
    `;
  };

  const renderPhotosTab = () => {
    const photos = data.photos || [];
    if (!photos.length) {
      return renderEmptyState({ icon: 'image-off', title: 'ยังไม่มีรูปภาพหรือเอกสารสแกน', subtitle: 'อัปโหลดรูปได้ที่หน้าใบประเมิน, ใบเตรียมรถ (ใบที่ 2) หรือคลังรถ' });
    }
    const grouped = new Map();
    photos.forEach((p, idx) => {
      const g = p.group || 'รูปภาพอื่นๆ';
      if (!grouped.has(g)) grouped.set(g, []);
      grouped.get(g).push({ ...p, _idx: idx });
    });

    return `
      <div class="space-y-5">
        ${Array.from(grouped.entries())
          .map(
            ([groupName, list]) => `
          <div>
            <div class="text-xs font-semibold text-slate-600 mb-2">${escapeHtml(groupName)} (${list.length})</div>
            <div class="grid grid-cols-3 gap-2.5">
              ${list
                .map(
                  (p) => `
                <button type="button" data-v360-photo="${p._idx}"
                  class="group text-left rounded-lg overflow-hidden border border-slate-200 bg-slate-50 hover:border-blue-400 transition">
                  <div class="aspect-video bg-slate-100 overflow-hidden">
                    <img src="/api/files/${encodeURIComponent(p.fileId)}" alt="${escapeHtml(p.caption || '')}"
                      class="w-full h-full object-cover group-hover:scale-105 transition" />
                  </div>
                  <div class="px-2 py-1 text-[11px] text-slate-600 truncate">${escapeHtml(p.caption || 'ดูรูปขยาย')}</div>
                </button>`
                )
                .join('')}
            </div>
          </div>`
          )
          .join('')}
      </div>
    `;
  };

  const renderCostTab = () => {
    const cb = data.costBreakdown;
    if (!cb) return '';
    const line = (label, val, cls = 'text-slate-800', bold = false) => `
      <div class="flex items-center justify-between py-2 border-b border-slate-100 last:border-b-0 text-sm ${bold ? 'font-bold' : ''}">
        <span class="${bold ? 'text-slate-900' : 'text-slate-600'}">${escapeHtml(label)}</span>
        <span class="tabular-nums ${cls}">฿${fmtMoney(val, false)}</span>
      </div>`;
    const profitPositive = cb.netProfit >= 0;
    return `
      <div class="space-y-4">
        <div class="rounded-xl border p-4 ${profitPositive ? 'bg-emerald-50/70 border-emerald-200' : 'bg-rose-50/70 border-rose-200'} flex items-center justify-between gap-4">
          <div>
            <div class="text-xs font-semibold ${profitPositive ? 'text-emerald-800' : 'text-rose-800'}">
              ${cb.realized ? 'กำไร(ขาดทุน)สุทธิรายคัน — รับรู้แล้ว' : 'กำไร(ขาดทุน)ประมาณการรายคัน'}
            </div>
            <div class="font-display text-2xl font-bold tabular-nums mt-0.5 ${profitPositive ? 'text-emerald-700' : 'text-rose-700'}">
              ฿${fmtMoney(cb.netProfit, false)}
            </div>
          </div>
          <div class="text-right">
            <div class="text-xs text-slate-500">อัตรากำไรสุทธิ</div>
            <div class="font-display text-lg font-bold tabular-nums ${profitPositive ? 'text-emerald-700' : 'text-rose-700'}">${cb.marginPct.toFixed(1)}%</div>
          </div>
        </div>

        <div class="rounded-xl border border-slate-200 bg-white p-4">
          <div class="text-xs font-semibold text-slate-500 uppercase mb-1">ฝั่งรายได้</div>
          ${line(cb.revenueLabel, cb.dealRevenue, 'text-slate-900')}
          ${line('รายได้ค่าคอม / ค่าจัดไฟแนนซ์ (4201)', cb.financeCommission, 'text-emerald-700')}
          <div class="text-xs font-semibold text-slate-500 uppercase mt-4 mb-1">ฝั่งต้นทุนรถและค่าใช้จ่ายการขาย</div>
          ${line('ราคาซื้อรถเข้า', cb.purchaseCost)}
          ${line('ค่าอะไหล่เก็บงาน (ใบที่ 2)', cb.reconPartsCost)}
          ${line('ค่าแรง / ซ่อมภายนอก (ใบที่ 2)', cb.reconLaborCost)}
          ${line('ค่าชุดแต่งติดตั้งเพิ่ม', cb.accessoryCost)}
          ${line('ค่าขนส่ง / ค่าใช้จ่ายอื่นรายคัน', cb.otherCost)}
          ${line('ต้นทุนชุดแต่งพ่วงยอดขาย', cb.bundledAccessoryCost)}
          ${line('รวมต้นทุนรถ + ชุดแต่ง', cb.totalCostWithBundle, 'text-slate-900', true)}
          ${line('ค่าคอมมิชชันขาย / นายหน้า (5202)', cb.salesCommission, 'text-rose-700')}
          ${line('ค่าของแถมส่งเสริมการขาย (5203)', cb.freebiesExpense, 'text-rose-700')}
        </div>
        <p class="text-[11px] text-slate-400">ข้อมูลนี้แสดงเฉพาะฝ่ายบริหาร (MANAGEMENT) และฝ่ายบัญชี (ACCOUNTING) เท่านั้น</p>
      </div>
    `;
  };

  const renderBody = () => {
    drawer.bodyEl.innerHTML = `
      <div class="border-b border-slate-200 -mx-6 px-6 -mt-2 mb-5 flex items-center gap-1 overflow-x-auto bg-white sticky top-0 z-10">
        ${tabs
          .map(
            (t) => `
          <button type="button" data-v360-tab="${t.id}" class="sub-tab ${activeTab === t.id ? 'active' : ''}">
            <i data-lucide="${t.icon}" class="w-4 h-4"></i>
            <span>${escapeHtml(t.label)}</span>
          </button>`
          )
          .join('')}
      </div>
      <div id="v360-tab-panel">
        ${
          activeTab === 'overview'
            ? renderOverviewTab()
            : activeTab === 'docs'
            ? renderDocsTab()
            : activeTab === 'photos'
            ? renderPhotosTab()
            : renderCostTab()
        }
      </div>
    `;
    drawer.bodyEl.querySelectorAll('[data-v360-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        activeTab = b.dataset.v360Tab;
        renderBody();
      });
    });
    drawer.bodyEl.querySelectorAll('[data-v360-photo]').forEach((b) => {
      b.addEventListener('click', () => openLightbox(data.photos || [], Number(b.dataset.v360Photo)));
    });
    drawer.bodyEl.querySelectorAll('[data-p-type]').forEach((b) => {
      b.addEventListener('click', () =>
        openPrintWindow(b.dataset.pType, b.dataset.pId || '', b.dataset.pExtra || '')
      );
    });
    refreshIcons();
  };

  renderBody();
}
