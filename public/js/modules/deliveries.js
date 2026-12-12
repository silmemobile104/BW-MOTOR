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
import { toast, openModal, openBlankTransferPrintModal, renderPhotoGallery, bindLiveSearch, refreshIcons } from '../utils/ui.js';

export async function renderDeliveries(container, { user, allowedMenus = [] }) {
  const canCreate = ['MANAGEMENT', 'SALES', 'INSPECTION'].includes(user.role) || allowedMenus.includes('deliveries');
  let search = '';
  let reqSeq = 0;

  container.innerHTML = `
    <div class="space-y-6">
      <!-- Pending Active Deals Ready / Checking 3-Point Hard Lock -->
      <div class="card overflow-hidden">
        <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <div>
            <h3 class="font-display text-sm font-semibold text-slate-900">คิวรอปล่อยรถและส่งมอบ (ตรวจสอบ 3 เงื่อนไขล็อกอัตโนมัติ — Hard Workflow Lock)</h3>
            <p class="text-xs text-slate-500">ระบบจะอนุญาตให้ออกใบส่งมอบ (ใบที่ 4) เฉพาะคันที่ผ่านทั้ง 1. ไฟแนนซ์อนุมัติ/เงินสด 2. QC ใบที่ 2 ผ่าน 3. บัญชียืนยันรับเงินใบที่ 3</p>
          </div>
        </div>
        <div id="del-pending-box" class="overflow-x-auto"></div>
      </div>

      <!-- Completed Deliveries (Doc 4 Archive) -->
      <div class="card overflow-hidden">
        <div class="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <h3 class="font-display text-sm font-semibold text-slate-900">ประวัติใบส่งมอบรถที่ยืนยันแล้ว (เอกสารใบที่ 4)</h3>
          <input id="del-search" type="search" value="${escapeHtml(search)}" placeholder="ค้นหาเลขที่ใบที่ 4, ชื่อผู้รับรถ, เลขบัตร..." class="input-field w-72 text-xs py-1.5" />
        </div>
        <div id="del-archive-box" class="overflow-x-auto"></div>
      </div>
    </div>
  `;

  const pendingBox = container.querySelector('#del-pending-box');
  const archiveBox = container.querySelector('#del-archive-box');

  async function load() {
    const seq = ++reqSeq;
    const [delivRes, dealsRes] = await Promise.all([
      api.get('/api/deliveries', { search, limit: 50 }),
      api.get('/api/sales', { status: 'ACTIVE', limit: 50 }),
    ]);
    if (seq !== reqSeq) return;

    const deliveries = delivRes.data || [];
    const activeDeals = dealsRes.data || [];

    pendingBox.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>ใบขาย (ใบที่ 3)</th>
            <th>ลูกค้า / รถ</th>
            <th>1. ไฟแนนซ์ / เงินสด</th>
            <th>3. บัญชี (ใบที่ 3)</th>
            <th>สถานะรถ</th>
            <th class="text-right">ตรวจสอบ &amp; ปล่อยรถ</th>
          </tr>
        </thead>
        <tbody>
          ${
            activeDeals.length
              ? activeDeals
                  .map(
                    (d) => `
            <tr>
              <td class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(d.docNo)}</td>
              <td>
                <div class="font-semibold">${escapeHtml(d.customerId?.fullName)}</div>
                <div class="text-xs text-slate-500">${escapeHtml(d.vehicleId?.brand)} ${escapeHtml(d.vehicleId?.modelSnapshot?.modelName)} (${escapeHtml(d.vehicleId?.color)}) • ${(d.bundledAccessories || []).length ? `ชุดแต่งพ่วง ${d.bundledAccessories.length} ชิ้น` : 'รถมาตรฐาน'}</div>
              </td>
              <td>${d.saleType === 'CASH' ? statusBadge('APPROVED', 'เงินสด (ผ่าน)') : statusBadge(d.financeInfo?.financeStatus)}</td>
              <td>${statusBadge(d.settlementStatus)}</td>
              <td>${statusBadge(d.vehicleId?.status)}</td>
              <td class="text-right whitespace-nowrap">
                ${canCreate ? `<button type="button" data-release-deal="${d._id}" class="btn-primary btn-sm"><i data-lucide="key" class="w-3.5 h-3.5"></i> ตรวจเงื่อนไข &amp; ออกใบที่ 4</button>` : '-'}
              </td>
            </tr>
          `
                  )
                  .join('')
              : `<tr><td colspan="6" class="text-center py-6 text-slate-400">ไม่มีรถคิวรอส่งมอบในขณะนี้</td></tr>`
          }
        </tbody>
      </table>
    `;

    archiveBox.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>เลขที่ใบที่ 4</th>
            <th>อ้างอิงใบขาย</th>
            <th>รถ (VIN / รุ่น)</th>
            <th>ผู้รับมอบรถ</th>
            <th>วันที่ส่งมอบ</th>
            <th>ผู้ส่งมอบ</th>
            <th class="text-right">พิมพ์เอกสาร</th>
          </tr>
        </thead>
        <tbody>
          ${
            deliveries.length
              ? deliveries
                  .map(
                    (del) => `
            <tr>
              <td class="font-semibold text-emerald-700 tabular-nums">${escapeHtml(del.docNo)}</td>
              <td class="text-xs tabular-nums">${escapeHtml(del.salesDealId?.docNo || '-')} (${DOC_TYPE_LABELS[del.salesDealId?.saleType] || '-'})</td>
              <td>
                <div class="font-semibold">${escapeHtml(del.vehicleId?.brand)} ${escapeHtml(del.vehicleId?.modelSnapshot?.modelName)} (${escapeHtml(del.vehicleId?.color)})</div>
                <div class="text-xs text-slate-500 tabular-nums">${escapeHtml(del.vehicleId?.vin || '-')}</div>
              </td>
              <td>
                <div class="font-medium">${escapeHtml(del.receiverName)}</div>
                <div class="text-xs text-slate-500 tabular-nums">บัตร: ${escapeHtml(del.receiverIdCard)}</div>
              </td>
              <td class="text-xs whitespace-nowrap">${fmtDate(del.deliveryDate)}</td>
              <td class="text-xs text-slate-600">${escapeHtml(del.deliveredBy?.fullName || '-')}</td>
              <td class="text-right whitespace-nowrap">
                <div class="inline-flex items-center gap-1">
                  <button type="button" data-print-del="${del._id}" class="btn-secondary btn-sm"><i data-lucide="printer" class="w-3.5 h-3.5"></i> ใบที่ 4</button>
                  <button type="button" data-print-blank-contract="${del._id}" class="btn-secondary btn-sm" title="พิมพ์สัญญาซื้อขาย (กรอกข้อมูลอัตโนมัติ)">สัญญาซื้อขาย</button>
                  <button type="button" data-print-blank-dlt="${del._id}" class="btn-secondary btn-sm" title="พิมพ์แบบคำขอโอน ขส.บ. 10 (กรอกข้อมูลอัตโนมัติ 2 หน้า)">ขส.บ.10</button>
                </div>
              </td>
            </tr>
          `
                  )
                  .join('')
              : `<tr><td colspan="7" class="text-center py-8 text-slate-400">ยังไม่มีประวัติใบส่งมอบรถ</td></tr>`
          }
        </tbody>
      </table>
    `;

    pendingBox.querySelectorAll('[data-release-deal]').forEach((b) => {
      b.onclick = () => openReleaseModal(b.dataset.releaseDeal);
    });
    archiveBox.querySelectorAll('[data-print-del]').forEach((b) => {
      b.onclick = () => openPrintWindow('DELIVERY', b.dataset.printDel);
    });
    archiveBox.querySelectorAll('[data-print-blank-contract]').forEach((b) => {
      b.onclick = () => openPrintWindow('BLANK_SALE_CONTRACT', b.dataset.printBlankContract, 'source=DELIVERY');
    });
    archiveBox.querySelectorAll('[data-print-blank-dlt]').forEach((b) => {
      b.onclick = () => openPrintWindow('BLANK_DLT_TRANSFER', b.dataset.printBlankDlt, 'source=DELIVERY');
    });
    refreshIcons();
  }

  bindLiveSearch(container.querySelector('#del-search'), (val) => {
    search = val;
    load();
  });

  async function openReleaseModal(dealId) {
    const [checkRes, dealRes] = await Promise.all([
      api.get(`/api/deliveries/check/${dealId}`),
      api.get(`/api/sales/${dealId}`),
    ]);
    const chk = checkRes.data;
    const deal = dealRes.data;
    let handoverPhotos = [];

    const defaultChecklist = [
      { item: 'สภาพตัวรถรอบคัน สี และอุปกรณ์มาตรฐานครบถ้วน', checked: true },
      { item: 'กุญแจรถครบ 2 ชุด (หรือ Smart Key + แผ่นรหัส)', checked: true },
      { item: 'คู่มือผู้ใช้ สมุดรับประกัน และเครื่องมือประจำรถ', checked: true },
      { item: 'ชุดแต่งพ่วงยอดขายและของแถมครบตรงตามใบจอง', checked: true },
      { item: 'เอกสารป้ายทะเบียน/ชุดจดทะเบียน และ พ.ร.บ.', checked: true },
    ];

    const lockPill = (ok, title) => `
      <div class="flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-semibold ${
        ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'
      }">
        <i data-lucide="${ok ? 'check-circle-2' : 'x-circle'}" class="w-4 h-4 shrink-0"></i>
        <span>${title}</span>
      </div>
    `;

    const { overlay, close } = openModal({
      title: `ออกใบส่งมอบรถ (เอกสารใบที่ 4) — อ้างอิง ${deal.docNo}`,
      subtitle: `${deal.vehicleId?.brand} ${deal.vehicleId?.modelSnapshot?.modelName} • ลูกค้า: ${deal.customerId?.fullName}`,
      size: 'lg',
      bodyHtml: `
        <div class="space-y-4 text-sm">
          <!-- 3-Point Hard Lock Banner -->
          <div class="space-y-2">
            <div class="font-display font-semibold text-xs text-slate-700 uppercase">ผลการตรวจ 3 เงื่อนไขล็อกก่อนปล่อยรถ (Backend Hard Lock)</div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
              ${lockPill(chk.checks.financePassed && chk.checks.discountPassed, '1. ไฟแนนซ์อนุมัติ / เงินสด + ส่วนลด')}
              ${lockPill(chk.checks.qcPassed, '2. ผ่าน QC ใบที่ 2 (PDI + ชุดแต่ง)')}
              ${lockPill(chk.checks.settlementPassed, '3. บัญชียืนยันรับเงิน (ใบที่ 3)')}
            </div>
            ${
              !chk.eligible
                ? `<div class="p-3 rounded-lg bg-rose-50 border border-rose-300 text-xs text-rose-800 space-y-1">
                     <div class="font-bold">ไม่สามารถปล่อยรถได้ในขณะนี้ (ระบบล็อกไว้):</div>
                     ${chk.reasons.map((r) => `<div>• ${escapeHtml(r)}</div>`).join('')}
                   </div>`
                : `<div class="p-3 rounded-lg bg-emerald-50 border border-emerald-300 text-xs text-emerald-800 font-semibold">
                     ผ่านครบทั้ง 3 เงื่อนไขแล้ว! เมื่อกดยืนยัน ระบบจะเปลี่ยนรถเป็น DELIVERED, ตัดสต็อกชุดแต่งพ่วงถาวร และสร้างลูกหนี้ไฟแนนซ์ (AR_FINANCE) อัตโนมัติ
                   </div>`
            }
          </div>

          <form id="deliv-form" class="space-y-3">
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div><label class="form-label">ชื่อผู้รับมอบรถ *</label><input name="receiverName" required value="${escapeHtml(deal.customerId?.fullName || '')}" class="input-field" /></div>
              <div><label class="form-label">เลขบัตรประชาชนผู้รับรถ *</label><input name="receiverIdCard" required value="${escapeHtml(deal.customerId?.idCardOrTaxId || '')}" class="input-field tabular-nums" /></div>
              <div><label class="form-label">เลขไมล์วันส่งมอบ (กม.)</label><input type="number" name="deliveryMileage" value="${deal.vehicleId?.mileage || 0}" class="input-field tabular-nums" /></div>
            </div>

            <div class="border border-slate-200 rounded-lg p-3 space-y-1.5">
              <div class="font-semibold text-xs text-slate-700 mb-1">รายการตรวจรับมอบกับลูกค้า (Handover Checklist)</div>
              ${defaultChecklist
                .map(
                  (c, idx) => `
                <label class="flex items-center gap-2 text-xs text-slate-700">
                  <input type="checkbox" name="chk_${idx}" checked class="rounded border-slate-300 text-[#1D4ED8]" />
                  <span>${escapeHtml(c.item)}</span>
                </label>
              `
                )
                .join('')}
            </div>

            <div class="border border-slate-200 rounded-lg p-3 space-y-2">
              <div class="flex items-center justify-between">
                <span class="font-semibold text-xs text-slate-700">รูปถ่ายส่งมอบรถกับลูกค้า</span>
                <label class="btn-secondary btn-sm cursor-pointer">
                  + อัปโหลดรูปส่งมอบ
                  <input type="file" id="del-upload" accept="image/*" multiple class="hidden" />
                </label>
              </div>
              <div id="del-photos">${renderPhotoGallery(handoverPhotos)}</div>
            </div>

            <div><label class="form-label">หมายเหตุส่งมอบ</label><input name="note" class="input-field" placeholder="หมายเหตุเพิ่มเติม..." /></div>
          </form>
        </div>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ปิด</button>
        <button type="submit" form="deliv-form" class="btn-emerald">
          <i data-lucide="check-circle" class="w-4 h-4"></i> ยืนยันส่งมอบรถ &amp; ออกใบที่ 4
        </button>
      `,
    });

    overlay.querySelector('#del-upload').onchange = async (e) => {
      if (!e.target.files.length) return;
      try {
        const up = await api.upload(
          e.target.files,
          'DELIVERIES',
          deal.docNo,
          'รูปถ่ายส่งมอบรถกับลูกค้า',
          'รูปถ่ายส่งมอบรถกับลูกค้า'
        );
        handoverPhotos.push(...up.data.map((f) => ({ fileId: f.fileId, caption: 'รูปถ่ายส่งมอบรถกับลูกค้า' })));
        overlay.querySelector('#del-photos').innerHTML = renderPhotoGallery(handoverPhotos);
        toast('อัปโหลดรูปถ่ายส่งมอบรถกับลูกค้าสำเร็จ');
      } catch (err) {
        toast(err.message, 'error');
      }
    };

    overlay.querySelector('#deliv-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const handoverChecklist = defaultChecklist.map((c, idx) => ({
        item: c.item,
        checked: fd.get(`chk_${idx}`) === 'on',
      }));
      try {
        const r = await api.post('/api/deliveries', {
          salesDealId: dealId,
          receiverName: fd.get('receiverName'),
          receiverIdCard: fd.get('receiverIdCard'),
          deliveryMileage: Number(fd.get('deliveryMileage') || 0),
          handoverChecklist,
          handoverPhotos,
          note: fd.get('note') || '',
        });
        toast(r.message);
        close();
        load();
        openBlankTransferPrintModal({
          title: `ส่งมอบรถสำเร็จ — ${r.data?.delivery?.docNo || ''}`,
          subtitle: 'ระบบกรอกข้อมูลเจ้าของโชว์รูม ลูกค้า ข้อมูลรถ ราคา และไฟแนนซ์ลงแบบฟอร์มให้อัตโนมัติ',
          source: 'DELIVERY',
          sourceId: r.data?.delivery?._id || '',
          primaryPrint: r.data?.delivery?._id
            ? { type: 'DELIVERY', id: r.data.delivery._id, label: 'พิมพ์ใบส่งมอบรถ (ใบที่ 4)' }
            : null,
        });
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  }

  await load();
}
