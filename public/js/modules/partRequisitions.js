import { api } from '../api.js';
import {
  escapeHtml,
  fmtMoney,
  fmtInt,
  fmtDate,
  bahtText,
  statusBadge,
  ROLE_LABELS,
  PART_REQ_STATUS_LABELS,
  PART_REQ_REF_LABELS,
  openPrintWindow,
} from '../utils/format.js';
import {
  toast,
  openModal,
  confirmDialog,
  renderPagination,
  bindLiveSearch,
  renderInStockProductPicker,
  bindInStockProductPickers,
  refreshIcons,
} from '../utils/ui.js';

/**
 * POP-UP ออกใบเบิกอะไหล่ใหม่ (1-Click Add อะไหล่ + ปรับจำนวน +/- + เลือกใบงานง่าย)
 * เรียกใช้ได้ทั้งจากเมนูใบเบิกอะไหล่, หน้าใบงานช่าง และหน้าใบเตรียมรถ (ใบที่ 2)
 */
export async function openPartRequisitionModal({
  refType = 'SERVICE_JOB',
  serviceJobId = '',
  vehiclePrepId = '',
  refDocNo = '',
  vehicleLabel = '',
  lockRef = false,
  onSaved = null,
} = {}) {
  let openJobs = [];
  let openPreps = [];

  if (!lockRef) {
    const [jobsRes, prepsRes] = await Promise.all([
      api.get('/api/service-jobs', { limit: 100 }).catch(() => ({ data: [] })),
      api.get('/api/preps', { limit: 100 }).catch(() => ({ data: [] })),
    ]);
    openJobs = (jobsRes.data || []).filter((j) => !['COMPLETED', 'CANCELLED', 'QC_PASSED'].includes(j.status));
    openPreps = (prepsRes.data || []).filter((p) => p.qcStatus !== 'QC_PASSED');
  }

  let currentRefType = refType;
  let chosenJobId = String(serviceJobId || '');
  let chosenPrepId = String(vehiclePrepId || '');
  let refFilterText = '';
  let selectedItems = [];
  let purposeTouched = Boolean(refDocNo);

  function buildAutoPurpose() {
    if (lockRef && refDocNo) {
      return `เบิกอะไหล่สำหรับเอกสาร ${refDocNo}${vehicleLabel ? ` (${vehicleLabel})` : ''}`;
    }
    if (currentRefType === 'SERVICE_JOB') {
      const j = openJobs.find((x) => String(x._id) === chosenJobId);
      if (j) {
        const veh = `${j.vehicleInfo?.brand || ''} ${j.vehicleInfo?.model || ''}`.trim();
        return `เบิกอะไหล่สำหรับใบงาน ${j.jobNo}${veh ? ` (${veh})` : ''}`;
      }
      return '';
    }
    if (currentRefType === 'VEHICLE_PREP') {
      const p = openPreps.find((x) => String(x._id) === chosenPrepId);
      if (p) {
        const veh = `${p.vehicleId?.brand || ''} ${p.vehicleId?.modelSnapshot?.modelName || ''}`.trim();
        return `เบิกอะไหล่เตรียมรถตามใบ ${p.docNo}${veh ? ` (${veh})` : ''}`;
      }
      return '';
    }
    return 'เบิกอะไหล่ใช้งานทั่วไปในแผนกช่าง';
  }

  const { overlay, close } = openModal({
    title: refDocNo
      ? `ออกใบเบิกอะไหล่ — อ้างอิง ${refDocNo}`
      : 'ออกใบเบิกอะไหล่ (ช่าง → ฝ่ายสต็อก)',
    subtitle: 'คลิกเลือกอะไหล่ที่มีในสต็อกจะเพิ่มลงใบเบิกทันที 1 คลิก แล้วส่งให้ฝ่ายสต็อกกดจ่ายตัดสต็อก',
    size: 'xl',
    bodyHtml: `
      <form id="part-req-form" class="space-y-4 text-sm">
        <!-- ขั้นที่ 1: เบิกสำหรับเอกสารไหน -->
        <div class="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
          <div class="flex items-center gap-2">
            <span class="w-6 h-6 rounded-full bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center shrink-0">1</span>
            <span class="font-display font-semibold text-slate-900">เบิกอะไหล่สำหรับงานใด</span>
          </div>

          ${
            lockRef
              ? `
            <div class="p-3 rounded-lg bg-white border border-blue-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div class="flex flex-wrap items-center gap-2">
                <span class="px-2 py-0.5 rounded bg-blue-50 text-[#1D4ED8] font-semibold">${escapeHtml(PART_REQ_REF_LABELS[refType] || refType)}</span>
                <strong class="text-slate-900 tabular-nums text-sm">${escapeHtml(refDocNo)}</strong>
              </div>
              ${vehicleLabel ? `<div class="font-semibold text-slate-700">${escapeHtml(vehicleLabel)}</div>` : ''}
            </div>
          `
              : `
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2" id="pr-reftype-pills">
              <button type="button" data-ref-pill="SERVICE_JOB" class="px-3 py-2.5 rounded-lg border text-left transition flex items-center gap-2.5">
                <i data-lucide="wrench" class="w-4 h-4 shrink-0"></i>
                <div>
                  <div class="font-semibold text-xs leading-tight">ใบงานช่าง (JOB)</div>
                  <div class="text-[11px] opacity-75">เปิดอยู่ ${openJobs.length} ใบงาน</div>
                </div>
              </button>
              <button type="button" data-ref-pill="VEHICLE_PREP" class="px-3 py-2.5 rounded-lg border text-left transition flex items-center gap-2.5">
                <i data-lucide="clipboard-check" class="w-4 h-4 shrink-0"></i>
                <div>
                  <div class="font-semibold text-xs leading-tight">ใบเตรียมรถ (ใบที่ 2)</div>
                  <div class="text-[11px] opacity-75">เปิดอยู่ ${openPreps.length} ใบ</div>
                </div>
              </button>
              <button type="button" data-ref-pill="GENERAL" class="px-3 py-2.5 rounded-lg border text-left transition flex items-center gap-2.5">
                <i data-lucide="package" class="w-4 h-4 shrink-0"></i>
                <div>
                  <div class="font-semibold text-xs leading-tight">ใช้งานทั่วไปแผนกช่าง</div>
                  <div class="text-[11px] opacity-75">ไม่ผูกใบงานเฉพาะ</div>
                </div>
              </button>
            </div>

            <div id="pr-ref-picker-wrap" class="space-y-2">
              <input id="pr-ref-search" type="search" placeholder="พิมพ์ค้นหาเลขใบงาน, ชื่อลูกค้า, รุ่นรถ, ทะเบียน..." class="input-field bg-white py-1.5 text-xs" />
              <div id="pr-ref-cards" class="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-1"></div>
            </div>
          `
          }
        </div>

        <!-- ขั้นที่ 2: เลือกอะไหล่ (คลิกเดียวเพิ่มทันที) -->
        <div class="rounded-xl border border-blue-200 bg-blue-50/40 p-3.5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="w-6 h-6 rounded-full bg-[#1D4ED8] text-white text-xs font-bold flex items-center justify-center shrink-0">2</span>
              <span class="font-display font-semibold text-slate-900">เลือกอะไหล่ / ชุดแต่งที่จะขอเบิก</span>
            </div>
            <span class="text-[11px] text-[#1D4ED8] font-medium bg-white px-2.5 py-0.5 rounded-full border border-blue-200">
              แสดงเฉพาะมีสต็อก • คลิกเลือกเพื่อเพิ่มลงใบเบิกทันที
            </span>
          </div>

          <div>
            ${renderInStockProductPicker({
              id: 'pr-prod-picker',
              name: 'pickProductId',
              showPrice: true,
              placeholder: 'พิมพ์ชื่ออะไหล่, รหัส SKU, หรือรุ่นรถ แล้วคลิกเลือกเพื่อเพิ่มลงใบเบิกทันที...',
            })}
          </div>

          <div id="pr-items-box" class="bg-white rounded-lg border border-slate-200 overflow-hidden"></div>
        </div>

        <!-- ขั้นที่ 3: เหตุผล & หมายเหตุ -->
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="form-label text-xs">รายละเอียดงาน / เหตุผลการเบิก *</label>
            <input id="pr-purpose" name="purpose" required class="input-field text-xs" value="${escapeHtml(
              buildAutoPurpose()
            )}" placeholder="เช่น เปลี่ยนผ้าเบรกหน้า เปลี่ยนถ่ายน้ำมันเครื่อง" />
          </div>
          <div>
            <label class="form-label text-xs">หมายเหตุถึงฝ่ายสต็อก (ไม่บังคับ)</label>
            <input name="note" class="input-field text-xs" placeholder="เช่น ต้องการเบิกด่วน ลูกค้ารอรับรถ" />
          </div>
        </div>
      </form>
    `,
    footerHtml: `
      <div class="mr-auto text-xs text-slate-500 hidden sm:block">
        <span id="pr-footer-count" class="font-semibold text-slate-800">0 รายการ</span>
      </div>
      <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
      <button type="submit" form="part-req-form" id="pr-submit-btn" class="btn-primary">
        <i data-lucide="send" class="w-4 h-4"></i> ส่งใบเบิกอะไหล่ให้ฝ่ายสต็อก
      </button>
    `,
  });

  const purposeInp = overlay.querySelector('#pr-purpose');
  const itemsBox = overlay.querySelector('#pr-items-box');
  const footerCountEl = overlay.querySelector('#pr-footer-count');

  purposeInp?.addEventListener('input', () => {
    purposeTouched = Boolean(purposeInp.value.trim());
  });

  function syncAutoPurpose() {
    if (!purposeInp || purposeTouched) return;
    purposeInp.value = buildAutoPurpose();
  }

  function addProductToCart(prod) {
    if (!prod) return;
    const maxStock = Number(prod.sellableQty || 0);
    if (maxStock <= 0) {
      toast(`สินค้า "${prod.name}" สต็อกหมดแล้ว`, 'warning');
      return;
    }
    const existing = selectedItems.find((x) => x.productId === prod._id);
    if (existing) {
      if (existing.qty + 1 > maxStock) {
        toast(`สต็อก "${prod.name}" คงเหลือสูงสุด ${maxStock} ${prod.unit || 'ชิ้น'}`, 'warning');
        return;
      }
      existing.qty += 1;
      toast(`เพิ่มจำนวน "${prod.name}" เป็น ${existing.qty} ${existing.unit}`, 'info');
    } else {
      selectedItems.push({
        productId: prod._id,
        sku: prod.sku,
        name: prod.name,
        unit: prod.unit || 'ชิ้น',
        qty: 1,
        maxStock,
        unitPrice: Number(prod.sellingPrice || 0),
      });
    }
    renderSelectedItems();
  }

  let prodPicker = null;
  const pickCtrls = bindInStockProductPickers(overlay, {
    onSelect: (prod) => {
      addProductToCart(prod);
      setTimeout(() => prodPicker?.clear(), 0);
    },
  });
  prodPicker = pickCtrls.get('pr-prod-picker');

  if (!lockRef) {
    const refPickerWrap = overlay.querySelector('#pr-ref-picker-wrap');
    const refCardsBox = overlay.querySelector('#pr-ref-cards');
    const refSearchInp = overlay.querySelector('#pr-ref-search');

    function renderRefPills() {
      overlay.querySelectorAll('[data-ref-pill]').forEach((btn) => {
        const active = btn.dataset.refPill === currentRefType;
        btn.className = `px-3 py-2.5 rounded-lg border text-left transition flex items-center gap-2.5 ${
          active
            ? 'bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-sm'
            : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:bg-blue-50/40'
        }`;
      });
      refPickerWrap.classList.toggle('hidden', currentRefType === 'GENERAL');
      renderRefCards();
      syncAutoPurpose();
    }

    function renderRefCards() {
      if (currentRefType === 'GENERAL') return;
      const q = refFilterText.trim().toLowerCase();

      if (currentRefType === 'SERVICE_JOB') {
        const list = openJobs.filter((j) => {
          if (!q) return true;
          const hay = `${j.jobNo} ${j.customerId?.fullName || ''} ${j.vehicleInfo?.brand || ''} ${
            j.vehicleInfo?.model || ''
          } ${j.vehicleInfo?.licensePlate || ''} ${j.symptomOrRequest || ''}`.toLowerCase();
          return hay.includes(q);
        });
        if (!list.length) {
          refCardsBox.innerHTML = `<div class="sm:col-span-2 py-4 text-center text-xs text-slate-400 bg-white rounded-lg border border-dashed border-slate-300">ไม่พบใบงานช่างที่เปิดอยู่ — ไปเปิดใบงานช่างก่อน หรือเลือก "ใช้งานทั่วไปแผนกช่าง"</div>`;
          return;
        }
        refCardsBox.innerHTML = list
          .map((j) => {
            const active = String(j._id) === chosenJobId;
            return `
            <button type="button" data-pick-job="${j._id}" class="text-left p-2.5 rounded-lg border transition ${
              active
                ? 'bg-blue-50 border-[#1D4ED8] ring-1 ring-[#1D4ED8]'
                : 'bg-white border-slate-200 hover:border-blue-300'
            }">
              <div class="flex items-center justify-between gap-2">
                <span class="font-bold text-xs text-[#1D4ED8] tabular-nums">${escapeHtml(j.jobNo)}</span>
                <span class="text-[10px] text-slate-500">${escapeHtml(j.vehicleInfo?.licensePlate || '-')}</span>
              </div>
              <div class="font-semibold text-xs text-slate-900 truncate mt-0.5">${escapeHtml(
                j.customerId?.fullName || '-'
              )} • ${escapeHtml(j.vehicleInfo?.brand || '')} ${escapeHtml(j.vehicleInfo?.model || '')}</div>
              <div class="text-[11px] text-slate-500 truncate">${escapeHtml(j.symptomOrRequest || '')}</div>
            </button>
          `;
          })
          .join('');
        refCardsBox.querySelectorAll('[data-pick-job]').forEach((b) => {
          b.onclick = () => {
            chosenJobId = b.dataset.pickJob;
            renderRefCards();
            syncAutoPurpose();
          };
        });
      } else {
        const list = openPreps.filter((p) => {
          if (!q) return true;
          const hay = `${p.docNo} ${p.vehicleId?.brand || ''} ${p.vehicleId?.modelSnapshot?.modelName || ''} ${
            p.vehicleId?.vin || ''
          } ${p.vehicleId?.licensePlate || ''}`.toLowerCase();
          return hay.includes(q);
        });
        if (!list.length) {
          refCardsBox.innerHTML = `<div class="sm:col-span-2 py-4 text-center text-xs text-slate-400 bg-white rounded-lg border border-dashed border-slate-300">ไม่พบใบเตรียมรถ (ใบที่ 2) ที่กำลังดำเนินการ</div>`;
          return;
        }
        refCardsBox.innerHTML = list
          .map((p) => {
            const active = String(p._id) === chosenPrepId;
            return `
            <button type="button" data-pick-prep="${p._id}" class="text-left p-2.5 rounded-lg border transition ${
              active
                ? 'bg-blue-50 border-[#1D4ED8] ring-1 ring-[#1D4ED8]'
                : 'bg-white border-slate-200 hover:border-blue-300'
            }">
              <div class="flex items-center justify-between gap-2">
                <span class="font-bold text-xs text-[#1D4ED8] tabular-nums">${escapeHtml(p.docNo)}</span>
                <span class="text-[10px] text-slate-500">${escapeHtml(p.vehicleId?.color || '')}</span>
              </div>
              <div class="font-semibold text-xs text-slate-900 truncate mt-0.5">${escapeHtml(
                p.vehicleId?.brand || ''
              )} ${escapeHtml(p.vehicleId?.modelSnapshot?.modelName || '')}</div>
              <div class="text-[11px] text-slate-500 truncate tabular-nums">VIN: ${escapeHtml(p.vehicleId?.vin || '-')}</div>
            </button>
          `;
          })
          .join('');
        refCardsBox.querySelectorAll('[data-pick-prep]').forEach((b) => {
          b.onclick = () => {
            chosenPrepId = b.dataset.pickPrep;
            renderRefCards();
            syncAutoPurpose();
          };
        });
      }
    }

    overlay.querySelectorAll('[data-ref-pill]').forEach((btn) => {
      btn.onclick = () => {
        currentRefType = btn.dataset.refPill;
        refFilterText = '';
        if (refSearchInp) refSearchInp.value = '';
        renderRefPills();
      };
    });

    bindLiveSearch(
      refSearchInp,
      (val) => {
        refFilterText = val;
        renderRefCards();
      },
      120
    );

    renderRefPills();
  }

  function renderSelectedItems() {
    const totalQty = selectedItems.reduce((s, i) => s + Number(i.qty || 0), 0);
    const grand = selectedItems.reduce((s, i) => s + Number(i.qty || 0) * Number(i.unitPrice || 0), 0);
    if (footerCountEl) {
      footerCountEl.textContent = selectedItems.length
        ? `${selectedItems.length} รายการ (${fmtInt(totalQty)} ชิ้น) • รวม ฿${fmtMoney(grand)}`
        : 'ยังไม่ได้เลือกอะไหล่';
    }

    if (!selectedItems.length) {
      itemsBox.innerHTML = `<div class="py-6 text-center text-xs text-slate-400">พิมพ์ค้นหาอะไหล่ในช่องด้านบนแล้วคลิกเลือก — ระบบจะเพิ่มลงตารางนี้ให้อัตโนมัติ</div>`;
      return;
    }

    itemsBox.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>รหัส / ชื่ออะไหล่</th>
            <th class="text-right">คงเหลือ</th>
            <th class="text-center w-36">จำนวนเบิก</th>
            <th class="text-right">ราคาขาย/หน่วย</th>
            <th class="text-right">รวม</th>
            <th class="text-right w-10"></th>
          </tr>
        </thead>
        <tbody>
          ${selectedItems
            .map(
              (item, idx) => `
            <tr>
              <td>
                <div class="font-semibold text-slate-900">${escapeHtml(item.name)}</div>
                <div class="text-[11px] text-slate-500 tabular-nums">${escapeHtml(item.sku)} • ${escapeHtml(item.unit)}</div>
              </td>
              <td class="text-right tabular-nums text-xs text-emerald-700 font-semibold whitespace-nowrap">${fmtInt(item.maxStock)}</td>
              <td class="text-center">
                <div class="inline-flex items-center gap-1">
                  <button type="button" data-item-dec="${idx}" class="w-7 h-7 rounded-md border border-slate-300 bg-white hover:bg-slate-100 font-bold text-slate-700 flex items-center justify-center">-</button>
                  <input type="number" min="1" max="${item.maxStock}" value="${item.qty}" data-item-qty="${idx}" class="input-field py-1 px-1 text-center text-xs tabular-nums w-14 font-semibold" />
                  <button type="button" data-item-inc="${idx}" class="w-7 h-7 rounded-md border border-slate-300 bg-white hover:bg-slate-100 font-bold text-slate-700 flex items-center justify-center">+</button>
                </div>
              </td>
              <td class="text-right tabular-nums text-xs whitespace-nowrap">฿${fmtMoney(item.unitPrice)}</td>
              <td class="text-right tabular-nums font-semibold whitespace-nowrap">฿${fmtMoney(item.qty * item.unitPrice)}</td>
              <td class="text-right">
                <button type="button" data-item-del="${idx}" title="ลบรายการ" class="p-1 text-rose-600 hover:bg-rose-50 rounded">&times;</button>
              </td>
            </tr>
          `
            )
            .join('')}
        </tbody>
        <tfoot>
          <tr class="bg-slate-50 font-semibold">
            <td colspan="4" class="text-right text-xs text-slate-600">
              รวม ${selectedItems.length} รายการ (${fmtInt(totalQty)} ชิ้น)
              ${grand > 0 ? `<span class="ml-1 text-slate-400 font-normal">(${bahtText(grand)})</span>` : ''}
            </td>
            <td class="text-right tabular-nums text-[#1D4ED8] whitespace-nowrap">฿${fmtMoney(grand)}</td>
            <td></td>
          </tr>
        </tfoot>
      </table>
    `;

    itemsBox.querySelectorAll('[data-item-dec]').forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.itemDec);
        if (selectedItems[i].qty > 1) {
          selectedItems[i].qty -= 1;
          renderSelectedItems();
        }
      };
    });
    itemsBox.querySelectorAll('[data-item-inc]').forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.itemInc);
        if (selectedItems[i].qty >= selectedItems[i].maxStock) {
          toast(`สต็อก "${selectedItems[i].name}" คงเหลือสูงสุด ${selectedItems[i].maxStock} ${selectedItems[i].unit}`, 'warning');
          return;
        }
        selectedItems[i].qty += 1;
        renderSelectedItems();
      };
    });
    itemsBox.querySelectorAll('[data-item-qty]').forEach((inp) => {
      inp.onchange = () => {
        const i = Number(inp.dataset.itemQty);
        const max = selectedItems[i].maxStock;
        let val = Math.max(1, Number(inp.value || 1));
        if (val > max) {
          toast(`สต็อก "${selectedItems[i].name}" คงเหลือสูงสุด ${max} ${selectedItems[i].unit}`, 'warning');
          val = max;
        }
        selectedItems[i].qty = val;
        renderSelectedItems();
      };
    });
    itemsBox.querySelectorAll('[data-item-del]').forEach((btn) => {
      btn.onclick = () => {
        selectedItems.splice(Number(btn.dataset.itemDel), 1);
        renderSelectedItems();
      };
    });
  }
  renderSelectedItems();

  overlay.querySelector('#part-req-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!selectedItems.length) {
      toast('กรุณาเลือกอะไหล่อย่างน้อย 1 รายการก่อนส่งใบเบิก', 'warning');
      return;
    }
    const fd = new FormData(e.target);
    const effectiveRefType = lockRef ? refType : currentRefType;
    const effectiveJobId = lockRef ? serviceJobId : chosenJobId;
    const effectivePrepId = lockRef ? vehiclePrepId : chosenPrepId;

    if (effectiveRefType === 'SERVICE_JOB' && !effectiveJobId) {
      toast('กรุณาคลิกเลือกใบงานช่าง (JOB) ที่ต้องการเบิกอะไหล่', 'warning');
      return;
    }
    if (effectiveRefType === 'VEHICLE_PREP' && !effectivePrepId) {
      toast('กรุณาคลิกเลือกใบเตรียมรถ (ใบที่ 2) ที่ต้องการเบิกอะไหล่', 'warning');
      return;
    }

    const submitBtn = overlay.querySelector('#pr-submit-btn');
    if (submitBtn) submitBtn.disabled = true;
    try {
      const r = await api.post('/api/part-requisitions', {
        refType: effectiveRefType,
        serviceJobId: effectiveRefType === 'SERVICE_JOB' ? effectiveJobId : null,
        vehiclePrepId: effectiveRefType === 'VEHICLE_PREP' ? effectivePrepId : null,
        purpose: String(fd.get('purpose') || '').trim() || buildAutoPurpose() || 'เบิกอะไหล่แผนกช่าง',
        note: String(fd.get('note') || '').trim(),
        items: selectedItems.map(({ productId, qty }) => ({ productId, qty })),
      });
      toast(r.message);
      close();
      if (typeof onSaved === 'function') await onSaved(r.data);
    } catch (err) {
      toast(err.message, 'error');
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  refreshIcons();
}

/**
 * POP-UP รายละเอียดใบเบิกอะไหล่ + เช็กสต็อกรายชิ้น + ปุ่มอนุมัติจ่ายตัดสต็อก (ฝ่ายสต็อก) / ปฏิเสธ / ยกเลิก / พิมพ์ A4
 */
export async function openRequisitionDetailModal(reqId, { user, onChanged = null } = {}) {
  const res = await api.get(`/api/part-requisitions/${reqId}`);
  const d = res.data;
  const canIssue = ['MANAGEMENT', 'INVENTORY'].includes(user?.role) && d.status === 'PENDING';
  const canCancel =
    d.status === 'PENDING' &&
    (user?.role === 'MANAGEMENT' || String(d.requestedBy?._id || d.requestedBy) === String(user?._id));

  const items = d.items || [];
  const totalQty = items.reduce((s, it) => s + Number(it.qty || 0), 0);
  const insufficientItems =
    d.status === 'PENDING'
      ? items.filter((it) => it.productId?.sellableQty !== undefined && Number(it.productId.sellableQty) < Number(it.qty))
      : [];

  const { overlay, close } = openModal({
    title: `ใบเบิกอะไหล่ — ${d.reqNo}`,
    subtitle: `${PART_REQ_REF_LABELS[d.refType] || d.refType}${d.refDocNo ? ` • อ้างอิง ${d.refDocNo}` : ''}`,
    size: 'lg',
    bodyHtml: `
      <div class="space-y-4 text-sm">
        <div class="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
          <div class="flex flex-wrap items-center gap-2">
            <span>${statusBadge(d.status, PART_REQ_STATUS_LABELS[d.status])}</span>
            ${d.vehicleLabel ? `<span class="text-xs font-semibold text-slate-800">${escapeHtml(d.vehicleLabel)}</span>` : ''}
          </div>
          <button type="button" id="pr-det-print" class="btn-secondary btn-sm">
            <i data-lucide="printer" class="w-4 h-4"></i> พิมพ์ใบเบิก A4
          </button>
        </div>

        ${
          insufficientItems.length > 0
            ? `
          <div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
            <i data-lucide="alert-triangle" class="w-4 h-4 shrink-0 mt-0.5 text-rose-600"></i>
            <div>
              <strong>สต็อกพร้อมขายไม่พอจ่าย (${insufficientItems.length} รายการ):</strong>
              ${insufficientItems.map((x) => `${escapeHtml(x.name)} (ขอ ${x.qty}, เหลือ ${x.productId?.sellableQty ?? 0})`).join(', ')}
              — กรุณารับสินค้าเข้าคลังก่อน หรือกดปฏิเสธใบเบิก
            </div>
          </div>
        `
            : ''
        }

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 border border-slate-200 rounded-xl p-3 text-xs bg-white">
          <div><span class="text-slate-500 block">ช่างผู้ขอเบิก</span><strong class="text-slate-900">${escapeHtml(d.requestedBy?.fullName || '-')}</strong></div>
          <div><span class="text-slate-500 block">วัน-เวลาขอเบิก</span><span class="tabular-nums">${fmtDate(d.requestedAt || d.createdAt, true)}</span></div>
          <div><span class="text-slate-500 block">ฝ่ายสต็อกผู้จ่าย</span><strong class="text-emerald-700">${escapeHtml(d.issuedBy?.fullName || 'รอจ่าย')}</strong></div>
          <div><span class="text-slate-500 block">วัน-เวลาจ่ายอะไหล่</span><span class="tabular-nums">${d.issuedAt ? fmtDate(d.issuedAt, true) : '-'}</span></div>
        </div>

        <div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
          <div><strong class="text-slate-700">เหตุผล/งานที่ทำ:</strong> ${escapeHtml(d.purpose || '-')}</div>
          ${d.note ? `<div><strong class="text-slate-700">หมายเหตุ:</strong> ${escapeHtml(d.note)}</div>` : ''}
          ${d.rejectReason ? `<div class="text-rose-700"><strong>เหตุผลปฏิเสธ/ยกเลิก:</strong> ${escapeHtml(d.rejectReason)}</div>` : ''}
        </div>

        <div class="border border-slate-200 rounded-xl overflow-hidden bg-white">
          <table class="data-table">
            <thead>
              <tr>
                <th class="w-10 text-center">#</th>
                <th>รหัส / รายการอะไหล่</th>
                <th class="text-right">ขอเบิก</th>
                ${d.status === 'PENDING' ? '<th class="text-right">สถานะสต็อกคลัง</th>' : ''}
                <th class="text-right">ราคา/หน่วย</th>
                <th class="text-right">รวม</th>
              </tr>
            </thead>
            <tbody>
              ${items
                .map((it, idx) => {
                  const stockNow = it.productId?.sellableQty;
                  const low = stockNow !== undefined && Number(stockNow) < Number(it.qty);
                  return `
                  <tr class="${low ? 'bg-rose-50/50' : ''}">
                    <td class="text-center text-xs text-slate-500">${idx + 1}</td>
                    <td>
                      <div class="font-semibold text-slate-900">${escapeHtml(it.name)}</div>
                      <div class="text-xs text-slate-500 tabular-nums">${escapeHtml(it.sku)} • ${escapeHtml(it.unit || 'ชิ้น')}</div>
                    </td>
                    <td class="text-right tabular-nums font-bold">${fmtInt(it.qty)}</td>
                    ${
                      d.status === 'PENDING'
                        ? `<td class="text-right tabular-nums whitespace-nowrap">
                            ${
                              stockNow !== undefined
                                ? low
                                  ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-700">ไม่พอ (เหลือ ${fmtInt(stockNow)})</span>`
                                  : `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700">พร้อมจ่าย (เหลือ ${fmtInt(stockNow)})</span>`
                                : '-'
                            }
                          </td>`
                        : ''
                    }
                    <td class="text-right tabular-nums">฿${fmtMoney(it.unitPrice)}</td>
                    <td class="text-right tabular-nums font-semibold">฿${fmtMoney(it.totalPrice)}</td>
                  </tr>
                `;
                })
                .join('')}
            </tbody>
            <tfoot>
              <tr class="bg-slate-50 font-bold">
                <td colspan="${d.status === 'PENDING' ? 5 : 4}" class="text-right text-xs">
                  รวม ${items.length} รายการ (${fmtInt(totalQty)} ชิ้น)
                  ${Number(d.totalAmount || 0) > 0 ? `<span class="ml-1 font-normal text-slate-500">(${bahtText(d.totalAmount)})</span>` : ''}
                </td>
                <td class="text-right tabular-nums text-[#1D4ED8] whitespace-nowrap">฿${fmtMoney(d.totalAmount)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    `,
    footerHtml: `
      ${canCancel ? `<button type="button" id="pr-det-cancel" class="btn-secondary text-rose-700 mr-auto">ยกเลิกใบเบิก</button>` : ''}
      ${
        canIssue
          ? `
        <button type="button" id="pr-det-reject" class="btn-rose">ปฏิเสธ</button>
        <button type="button" id="pr-det-issue" ${insufficientItems.length > 0 ? 'disabled' : ''} class="btn-emerald">
          <i data-lucide="package-check" class="w-4 h-4"></i> อนุมัติจ่ายอะไหล่ &amp; ตัดสต็อก
        </button>
      `
          : ''
      }
      <button type="button" data-close-modal class="btn-secondary">ปิด</button>
    `,
  });

  overlay.querySelector('#pr-det-print').onclick = () => openPrintWindow('PART_REQUISITION', d._id);

  overlay.querySelector('#pr-det-issue')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: `ยืนยันจ่ายอะไหล่ตามใบเบิก ${d.reqNo}`,
      message: `ระบบจะตัดสต็อกพร้อมขายจำนวน ${items.length} รายการ (${fmtInt(totalQty)} ชิ้น) และโอนเข้าเอกสาร ${d.refDocNo || 'แผนกช่าง'} ทันที ยืนยันหรือไม่?`,
      confirmText: 'ยืนยันจ่ายอะไหล่ & ตัดสต็อก',
      tone: 'emerald',
    });
    if (!ok) return;
    try {
      const r = await api.post(`/api/part-requisitions/${d._id}/issue`, {});
      toast(r.message);
      close();
      if (typeof onChanged === 'function') await onChanged(r.data);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  overlay.querySelector('#pr-det-reject')?.addEventListener('click', () => {
    openModal({
      title: `ปฏิเสธใบเบิกอะไหล่ — ${d.reqNo}`,
      size: 'sm',
      bodyHtml: `
        <form id="pr-rej-form" class="space-y-3 text-sm">
          <div>
            <label class="form-label">ระบุเหตุผลที่ปฏิเสธใบเบิก *</label>
            <textarea name="reason" rows="3" required class="input-field" placeholder="เช่น อะไหล่ไม่ตรงรุ่น / เบิกซ้ำซ้อน / สต็อกไม่พอ"></textarea>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="pr-rej-form" class="btn-rose">ยืนยันปฏิเสธ</button>
      `,
      onMount(rOv, closeRej) {
        rOv.querySelector('#pr-rej-form').addEventListener('submit', async (ev) => {
          ev.preventDefault();
          const reason = new FormData(ev.target).get('reason');
          try {
            const r = await api.put(`/api/part-requisitions/${d._id}/reject`, { reason });
            toast(r.message, 'warning');
            closeRej();
            close();
            if (typeof onChanged === 'function') await onChanged(r.data);
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  });

  overlay.querySelector('#pr-det-cancel')?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: `ยกเลิกใบเบิกอะไหล่ ${d.reqNo}`,
      message: 'ยืนยันยกเลิกใบเบิกอะไหล่ฉบับนี้ใช่หรือไม่?',
      confirmText: 'ยืนยันยกเลิก',
      tone: 'rose',
    });
    if (!ok) return;
    try {
      const r = await api.put(`/api/part-requisitions/${d._id}/cancel`, { reason: 'ยกเลิกโดยผู้ขอเบิก' });
      toast(r.message, 'warning');
      close();
      if (typeof onChanged === 'function') await onChanged(r.data);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  refreshIcons();
}

export async function renderPartRequisitions(container, { user, onBadgesUpdated } = {}) {
  const canCreate = ['MANAGEMENT', 'MECHANIC', 'INSPECTION', 'INVENTORY'].includes(user.role);
  const canIssue = ['MANAGEMENT', 'INVENTORY'].includes(user.role);
  const state = {
    status: user.role === 'INVENTORY' ? 'PENDING' : '',
    refType: '',
    search: '',
    page: 1,
    limit: 40,
  };
  let reqSeq = 0;

  container.innerHTML = `
    <div class="space-y-4">
      <!-- Pending Alert Banner for Stock / Management -->
      <div id="pr-pending-banner" class="hidden rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
        <div class="flex items-center gap-2 font-semibold">
          <i data-lucide="bell-ring" class="w-4 h-4 text-amber-600 shrink-0"></i>
          <span id="pr-pending-banner-text"></span>
        </div>
        <button type="button" id="pr-banner-show-pending" class="btn-primary btn-sm">ดูใบเบิกรอจ่ายทันที</button>
      </div>

      <!-- KPI Filter Cards -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button type="button" data-kpi="PENDING" class="card p-4 text-left hover:border-amber-400 transition">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-amber-700">รอฝ่ายสต็อกจ่าย</span>
            <i data-lucide="clock" class="w-4 h-4 text-amber-500"></i>
          </div>
          <div id="pr-kpi-pending" class="font-display text-2xl font-bold text-amber-700 mt-1 tabular-nums">-</div>
        </button>
        <button type="button" data-kpi="ISSUED" class="card p-4 text-left hover:border-emerald-400 transition">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-emerald-700">จ่ายอะไหล่แล้ว</span>
            <i data-lucide="package-check" class="w-4 h-4 text-emerald-500"></i>
          </div>
          <div id="pr-kpi-issued" class="font-display text-2xl font-bold text-emerald-700 mt-1 tabular-nums">-</div>
        </button>
        <button type="button" data-kpi="REJECTED" class="card p-4 text-left hover:border-rose-400 transition">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-rose-700">ปฏิเสธใบเบิก</span>
            <i data-lucide="x-circle" class="w-4 h-4 text-rose-500"></i>
          </div>
          <div id="pr-kpi-rejected" class="font-display text-2xl font-bold text-rose-700 mt-1 tabular-nums">-</div>
        </button>
        <button type="button" data-kpi="" class="card p-4 text-left hover:border-[#1D4ED8] transition">
          <div class="flex items-center justify-between">
            <span class="text-xs font-semibold text-slate-600">ใบเบิกทั้งหมด</span>
            <i data-lucide="clipboard-list" class="w-4 h-4 text-slate-400"></i>
          </div>
          <div id="pr-kpi-total" class="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">-</div>
        </button>
      </div>

      <!-- Instant Filter Bar (Zero Search Button) -->
      <div class="card p-3.5 flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <input id="pr-search" type="search" value="" placeholder="ค้นหาเลข REQ, เลขใบงาน, ชื่ออะไหล่, ช่างผู้เบิก, ทะเบียน..." class="input-field w-72 max-w-full" />
          <select id="pr-status" class="input-field w-44">
            <option value="">ทุกสถานะ</option>
            <option value="PENDING" ${state.status === 'PENDING' ? 'selected' : ''}>รอฝ่ายสต็อกจ่าย</option>
            <option value="ISSUED">จ่ายอะไหล่แล้ว</option>
            <option value="REJECTED">ปฏิเสธใบเบิก</option>
            <option value="CANCELLED">ยกเลิกใบเบิก</option>
          </select>
          <select id="pr-ref-filter" class="input-field w-44">
            <option value="">ทุกประเภทงาน</option>
            <option value="SERVICE_JOB">ใบงานช่าง (JOB)</option>
            <option value="VEHICLE_PREP">ใบเตรียมรถ (ใบที่ 2)</option>
            <option value="GENERAL">ใช้งานทั่วไปแผนกช่าง</option>
          </select>
        </div>
        ${
          canCreate
            ? `<button type="button" id="btn-new-part-req" class="btn-primary">
                <i data-lucide="clipboard-plus" class="w-4 h-4"></i> ออกใบเบิกอะไหล่ใหม่
              </button>`
            : ''
        }
      </div>

      <div id="pr-results" class="card overflow-hidden"></div>
    </div>
  `;

  const resultsBox = container.querySelector('#pr-results');

  function syncActiveKpiCard() {
    container.querySelectorAll('[data-kpi]').forEach((btn) => {
      const active = btn.dataset.kpi === state.status;
      btn.classList.toggle('ring-2', active);
      btn.classList.toggle('ring-[#1D4ED8]', active);
      btn.classList.toggle('bg-blue-50/30', active);
    });
  }

  async function load() {
    const seq = ++reqSeq;
    syncActiveKpiCard();
    const res = await api.get('/api/part-requisitions', state);
    if (seq !== reqSeq) return;

    const rows = res.data || [];
    const sum = res.summary || {};
    if (typeof onBadgesUpdated === 'function') {
      onBadgesUpdated({ partRequisitions: sum.pending || 0 });
    }
    container.querySelector('#pr-kpi-pending').textContent = fmtInt(sum.pending || 0);
    container.querySelector('#pr-kpi-issued').textContent = fmtInt(sum.issued || 0);
    container.querySelector('#pr-kpi-rejected').textContent = fmtInt(sum.rejected || 0);
    container.querySelector('#pr-kpi-total').textContent = fmtInt(sum.total || 0);

    const banner = container.querySelector('#pr-pending-banner');
    if (canIssue && (sum.pending || 0) > 0 && state.status !== 'PENDING') {
      banner.classList.remove('hidden');
      container.querySelector('#pr-pending-banner-text').textContent =
        `มีใบเบิกอะไหล่จากฝ่ายช่างรอตรวจสอบและจ่ายจำนวน ${fmtInt(sum.pending)} ใบ`;
    } else {
      banner.classList.add('hidden');
    }

    resultsBox.innerHTML = `
      <div class="overflow-x-auto">
        <table class="data-table">
          <thead>
            <tr>
              <th>เลขที่ใบเบิก</th>
              <th>อ้างอิงเอกสาร / รถ</th>
              <th>รายการอะไหล่ที่ขอเบิก</th>
              <th>ช่างผู้ขอเบิก</th>
              <th>สถานะ</th>
              <th class="text-right">มูลค่าขาย</th>
              <th class="text-right">จัดการ</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map((r) => {
                      const isPending = r.status === 'PENDING';
                      const itemsPreview = (r.items || []).slice(0, 3);
                      const moreCount = Math.max(0, (r.items || []).length - 3);
                      return `
                <tr class="${isPending ? 'bg-amber-50/30' : ''}">
                  <td class="whitespace-nowrap">
                    <div class="font-semibold text-[#1D4ED8] tabular-nums">${escapeHtml(r.reqNo)}</div>
                    <div class="text-[11px] text-slate-500 tabular-nums">${fmtDate(r.requestedAt || r.createdAt, true)}</div>
                  </td>
                  <td class="text-xs">
                    <div class="font-semibold text-slate-900">${escapeHtml(r.refDocNo || PART_REQ_REF_LABELS[r.refType] || '-')}</div>
                    <div class="text-slate-500">${escapeHtml(r.vehicleLabel || r.purpose || '-')}</div>
                  </td>
                  <td class="text-xs max-w-sm">
                    <div class="flex flex-wrap gap-1">
                      ${itemsPreview
                        .map(
                          (i) =>
                            `<span class="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[11px]">${escapeHtml(
                              i.name
                            )} <strong class="ml-1 text-[#1D4ED8] tabular-nums">×${fmtInt(i.qty)}</strong></span>`
                        )
                        .join('')}
                      ${
                        moreCount > 0
                          ? `<span class="inline-flex items-center px-2 py-0.5 rounded bg-blue-50 text-[#1D4ED8] text-[11px] font-semibold">+อีก ${moreCount} รายการ</span>`
                          : ''
                      }
                    </div>
                  </td>
                  <td class="text-xs whitespace-nowrap">
                    <div class="font-medium text-slate-800">${escapeHtml(r.requestedBy?.fullName || '-')}</div>
                    <div class="text-slate-400">${escapeHtml(ROLE_LABELS[r.requestedBy?.role] || '')}</div>
                  </td>
                  <td class="whitespace-nowrap">${statusBadge(r.status, PART_REQ_STATUS_LABELS[r.status])}</td>
                  <td class="text-right tabular-nums font-semibold whitespace-nowrap">฿${fmtMoney(r.totalAmount)}</td>
                  <td class="text-right whitespace-nowrap">
                    <div class="inline-flex items-center gap-1">
                      <button type="button" data-open-req="${r._id}" class="${
                        canIssue && isPending ? 'btn-primary' : 'btn-secondary'
                      } btn-sm">${canIssue && isPending ? 'ตรวจ & จ่ายอะไหล่' : 'เปิดดู'}</button>
                      <button type="button" data-print-req="${r._id}" class="btn-secondary btn-sm" title="พิมพ์ใบเบิก A4">
                        <i data-lucide="printer" class="w-3.5 h-3.5"></i>
                      </button>
                    </div>
                  </td>
                </tr>
              `;
                    })
                    .join('')
                : `<tr><td colspan="7" class="text-center py-10 text-slate-400">
                    ${
                      state.status === 'PENDING'
                        ? 'ไม่มีใบเบิกอะไหล่ค้างรอจ่าย — กดการ์ด "ใบเบิกทั้งหมด" เพื่อดูประวัติย้อนหลัง'
                        : 'ยังไม่มีรายการใบเบิกอะไหล่ในเงื่อนไขนี้'
                    }
                  </td></tr>`
            }
          </tbody>
        </table>
      </div>
      ${renderPagination({ page: state.page, limit: state.limit, total: res.total })}
    `;

    resultsBox.querySelectorAll('[data-open-req]').forEach((b) => {
      b.onclick = () => openRequisitionDetailModal(b.dataset.openReq, { user, onChanged: () => load() });
    });
    resultsBox.querySelectorAll('[data-print-req]').forEach((b) => {
      b.onclick = () => openPrintWindow('PART_REQUISITION', b.dataset.printReq);
    });
    resultsBox.querySelectorAll('[data-page]').forEach((b) => {
      b.onclick = () => {
        state.page = Number(b.dataset.page);
        load();
      };
    });
    refreshIcons();
  }

  container.querySelector('#pr-banner-show-pending')?.addEventListener('click', () => {
    state.status = 'PENDING';
    state.page = 1;
    container.querySelector('#pr-status').value = 'PENDING';
    load();
  });
  container.querySelectorAll('[data-kpi]').forEach((btn) => {
    btn.onclick = () => {
      state.status = btn.dataset.kpi;
      state.page = 1;
      container.querySelector('#pr-status').value = state.status;
      load();
    };
  });
  bindLiveSearch(container.querySelector('#pr-search'), (val) => {
    state.search = val;
    state.page = 1;
    load();
  });
  container.querySelector('#pr-status').addEventListener('change', (e) => {
    state.status = e.target.value;
    state.page = 1;
    load();
  });
  container.querySelector('#pr-ref-filter').addEventListener('change', (e) => {
    state.refType = e.target.value;
    state.page = 1;
    load();
  });
  container.querySelector('#btn-new-part-req')?.addEventListener('click', () => {
    openPartRequisitionModal({
      onSaved: (created) => {
        load();
        if (created?._id) {
          openRequisitionDetailModal(created._id, { user, onChanged: () => load() });
        }
      },
    });
  });

  refreshIcons();
  await load();
}
