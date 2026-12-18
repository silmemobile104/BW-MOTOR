import { api } from '../api.js';
import {
  escapeHtml,
  fmtMoney,
  fmtInt,
  SUPPLIER_CATEGORY_LABELS,
  SERVICE_CATEGORY_LABELS,
  statusBadge,
} from '../utils/format.js';
import { toast, openModal, bindLiveSearch, refreshIcons } from '../utils/ui.js';
import { readThaiIdCard } from '../utils/smartcard.js';

export async function renderMasters(container, { user, allowedMenus = [], routeParams = {} }) {
  const isMgmt = user.role === 'MANAGEMENT';
  const canViewSuppliers = ['MANAGEMENT', 'PURCHASING', 'INVENTORY', 'ACCOUNTING'].includes(user.role) || allowedMenus.includes('masters') || allowedMenus.includes('purchasing');
  const canEditModels = ['MANAGEMENT', 'PURCHASING'].includes(user.role) || allowedMenus.includes('masters');
  const canEditFinances = ['MANAGEMENT', 'ACCOUNTING'].includes(user.role) || allowedMenus.includes('accounting');
  const canEditSuppliers = ['MANAGEMENT', 'PURCHASING', 'ACCOUNTING'].includes(user.role) || allowedMenus.includes('masters');
  const canEditServices = ['MANAGEMENT', 'ACCOUNTING', 'PURCHASING'].includes(user.role);
  const validTabs = ['models', 'services', 'finances', 'settings', ...(canViewSuppliers ? ['suppliers'] : [])];
  const reqTab = routeParams.initialTab;
  let tab = validTabs.includes(reqTab) ? reqTab : user.role === 'PURCHASING' ? 'suppliers' : 'models';
  const modelFilter = { brand: '', search: '' };
  const supplierFilter = { category: '', search: '' };
  const serviceFilter = { category: '', search: '' };
  let currentRows = [];
  let reqSeq = 0;

  function openModelModal(m = null) {
    const isEdit = Boolean(m);
    openModal({
      title: isEdit ? `แก้ไขรุ่นรถ — ${m.modelName}` : 'เพิ่มรุ่นรถใหม่ (Honda / Yamaha)',
      size: 'md',
      bodyHtml: `
        <form id="m-form" class="grid grid-cols-2 gap-3 text-sm">
          <div><label class="form-label">ยี่ห้อ *</label><select name="brand" class="input-field"><option value="HONDA" ${m?.brand === 'HONDA' ? 'selected' : ''}>HONDA</option><option value="YAMAHA" ${m?.brand === 'YAMAHA' ? 'selected' : ''}>YAMAHA</option></select></div>
          <div><label class="form-label">รหัสรุ่น *</label><input name="modelCode" required value="${escapeHtml(m?.modelCode || '')}" class="input-field uppercase" placeholder="HND-LEAD125" /></div>
          <div><label class="form-label">ชื่อรุ่น *</label><input name="modelName" required value="${escapeHtml(m?.modelName || '')}" class="input-field" placeholder="Lead 125" /></div>
          <div><label class="form-label">รุ่นย่อย</label><input name="subModel" value="${escapeHtml(m?.subModel || '')}" class="input-field" placeholder="Standard" /></div>
          <div><label class="form-label">ซีซี *</label><input type="number" name="cc" required value="${m?.cc || 125}" class="input-field tabular-nums" /></div>
          <div><label class="form-label">ราคากลาง (บาท) *</label><input type="number" name="standardPrice" required value="${m?.standardPrice || 58500}" class="input-field tabular-nums" /></div>
          <div class="col-span-2"><label class="form-label">สีมาตรฐาน (คั่นด้วยลูกน้ำ)</label><input name="colors" value="${escapeHtml((m?.colors || []).join(', '))}" class="input-field" placeholder="ขาว, ดำ, แดง" /></div>
        </form>
      `,
      footerHtml: `<button type="button" data-close-modal class="btn-secondary">ยกเลิก</button><button type="submit" form="m-form" class="btn-primary">บันทึก</button>`,
      onMount(ov, close) {
        ov.querySelector('#m-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            const payload = {
              ...Object.fromEntries(fd),
              cc: Number(fd.get('cc')),
              standardPrice: Number(fd.get('standardPrice')),
            };
            const r = isEdit
              ? await api.put(`/api/bike-models/${m._id}`, payload)
              : await api.post('/api/bike-models', payload);
            toast(r.message);
            close();
            load();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  }

  function openSupplierModal(s = null) {
    const isEdit = Boolean(s);
    openModal({
      title: isEdit ? `แก้ไขข้อมูลคู่ค้า — ${s.name}` : 'เพิ่มข้อมูลคู่ค้า / ดีลเลอร์',
      size: 'md',
      bodyHtml: `
        <form id="s-form" class="grid grid-cols-2 gap-3 text-sm">
          <div class="col-span-2"><label class="form-label">ชื่อคู่ค้า *</label><input name="name" required value="${escapeHtml(s?.name || '')}" class="input-field" /></div>
          <div><label class="form-label">ประเภทคู่ค้า *</label><select name="category" class="input-field"><option value="BIKE_DEALER" ${s?.category === 'BIKE_DEALER' ? 'selected' : ''}>ดีลเลอร์รถใหม่</option><option value="PARTS" ${s?.category === 'PARTS' ? 'selected' : ''}>ผู้จำหน่ายอะไหล่/ชุดแต่ง</option><option value="USED_SELLER" ${s?.category === 'USED_SELLER' ? 'selected' : ''}>ผู้ค้ารถมือ 2</option></select></div>
          <div><label class="form-label">เบอร์โทร *</label><input name="phone" required value="${escapeHtml(s?.phone || '')}" class="input-field" /></div>
          <div><label class="form-label">ผู้ติดต่อ</label><input name="contactPerson" value="${escapeHtml(s?.contactPerson || '')}" class="input-field" /></div>
          <div><label class="form-label">เลขผู้เสียภาษี</label><input name="taxId" value="${escapeHtml(s?.taxId || '')}" class="input-field tabular-nums" /></div>
          <div class="col-span-2"><label class="form-label">ที่อยู่</label><input name="address" value="${escapeHtml(s?.address || '')}" class="input-field" /></div>
        </form>
      `,
      footerHtml: `<button type="button" data-close-modal class="btn-secondary">ยกเลิก</button><button type="submit" form="s-form" class="btn-primary">บันทึก</button>`,
      onMount(ov, close) {
        ov.querySelector('#s-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const payload = Object.fromEntries(new FormData(e.target));
            const r = isEdit
              ? await api.put(`/api/suppliers/${s._id}`, payload)
              : await api.post('/api/suppliers', payload);
            toast(r.message);
            close();
            load();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  }

  function openFinanceModal(f = null) {
    const isEdit = Boolean(f);
    const QUICK_TERMS = [12, 18, 24, 30, 36, 48, 60, 72];
    const DEFAULT_NEW_RATES = [
      { termMonths: 12, flatRateMonthly: 1.19, fee: 1200 },
      { termMonths: 24, flatRateMonthly: 1.19, fee: 1200 },
      { termMonths: 36, flatRateMonthly: 1.25, fee: 1200 },
      { termMonths: 48, flatRateMonthly: 1.29, fee: 1200 },
    ];
    const DEFAULT_USED_RATES = [
      { termMonths: 12, flatRateMonthly: 1.55, fee: 1500 },
      { termMonths: 24, flatRateMonthly: 1.55, fee: 1500 },
      { termMonths: 36, flatRateMonthly: 1.65, fee: 1500 },
    ];

    const rateState = {
      NEW: isEdit
        ? (f.rateTables || [])
            .filter((r) => r.condition === 'NEW')
            .map((r) => ({
              termMonths: Number(r.termMonths),
              flatRateMonthly: Number(r.flatRateMonthly ?? 0),
              fee: Number(r.fee ?? 0),
            }))
            .sort((a, b) => a.termMonths - b.termMonths)
        : DEFAULT_NEW_RATES.map((r) => ({ ...r })),
      USED: isEdit
        ? (f.rateTables || [])
            .filter((r) => r.condition === 'USED')
            .map((r) => ({
              termMonths: Number(r.termMonths),
              flatRateMonthly: Number(r.flatRateMonthly ?? 0),
              fee: Number(r.fee ?? 0),
            }))
            .sort((a, b) => a.termMonths - b.termMonths)
        : DEFAULT_USED_RATES.map((r) => ({ ...r })),
    };

    openModal({
      title: isEdit ? `แก้ไขข้อมูลและตารางดอกเบี้ย — ${f.name}` : 'เพิ่มบริษัทไฟแนนซ์ & กำหนดตารางดอกเบี้ย',
      subtitle: 'ปรับจำนวนงวด (1–120 เดือน), ดอกเบี้ยแต่ละงวด และค่าธรรมเนียมแยกอิสระทั้งรถมือ 1 และรถมือ 2',
      size: 'xl',
      bodyHtml: `
        <form id="f-form" class="space-y-5 text-sm">
          <!-- Company Profile -->
          <div class="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h4 class="font-display text-sm font-semibold text-slate-900">1. ข้อมูลบริษัทไฟแนนซ์</h4>
              ${
                isEdit
                  ? `<label class="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                      <span class="bw-switch">
                        <input type="checkbox" name="isActive" ${f.isActive !== false ? 'checked' : ''} />
                        <span class="bw-switch-track"></span>
                      </span>
                      เปิดใช้งานในหน้างานขาย
                    </label>`
                  : ''
              }
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div><label class="form-label">ชื่อบริษัทไฟแนนซ์ *</label><input name="name" required value="${escapeHtml(f?.name || '')}" class="input-field" placeholder="เช่น กรุงศรี ออโต้, ที ลีสซิ่ง" /></div>
              <div><label class="form-label">ข้อมูลติดต่อ / เบอร์โทร</label><input name="contactInfo" value="${escapeHtml(f?.contactInfo || '')}" class="input-field" placeholder="ชื่อมาร์เก็ตติ้ง / เบอร์โทร" /></div>
              <div><label class="form-label">เลขผู้เสียภาษี</label><input name="taxId" value="${escapeHtml(f?.taxId || '')}" class="input-field tabular-nums" /></div>
              <div class="sm:col-span-3"><label class="form-label">ที่อยู่</label><input name="address" value="${escapeHtml(f?.address || '')}" class="input-field" /></div>
            </div>
          </div>

          <!-- Free-Form Rate Tables (NEW & USED side-by-side) -->
          <div class="space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 class="font-display text-sm font-semibold text-slate-900">2. ตารางจำนวนงวด ดอกเบี้ย และค่าธรรมเนียม (ปรับอิสระทุกช่อง)</h4>
                <p class="text-xs text-slate-500">เพิ่ม/ลบจำนวนงวดใดก็ได้ (1–120 เดือน) และตั้งดอกเบี้ย + ค่าธรรมเนียมแยกกันในแต่ละงวด — มีผลทันทีในหน้าคำนวณผ่อนและเปิดใบจอง</p>
              </div>
            </div>
            <div id="fin-rate-editor" class="grid grid-cols-1 lg:grid-cols-2 gap-4"></div>
            <div id="fin-rate-error" class="hidden text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 font-medium"></div>
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="f-form" class="btn-primary">
          <i data-lucide="save" class="w-4 h-4"></i> บันทึกข้อมูล &amp; ตารางดอกเบี้ย
        </button>
      `,
      onMount(ov, close) {
        const editorHost = ov.querySelector('#fin-rate-editor');
        const errBox = ov.querySelector('#fin-rate-error');

        function findDuplicateTerms(list) {
          const counts = new Map();
          for (const r of list) {
            const t = Number(r.termMonths);
            if (Number.isInteger(t) && t > 0) {
              counts.set(t, (counts.get(t) || 0) + 1);
            }
          }
          return new Set(Array.from(counts.entries()).filter(([, c]) => c > 1).map(([t]) => t));
        }

        function renderConditionSection(cond) {
          const isNew = cond === 'NEW';
          const list = rateState[cond];
          const dups = findDuplicateTerms(list);
          const existingSet = new Set(list.map((r) => Number(r.termMonths)));
          const accentBadge = isNew
            ? 'bg-blue-50 text-[#1D4ED8] border-blue-200'
            : 'bg-amber-50 text-amber-800 border-amber-200';
          const headerBorder = isNew ? 'border-t-2 border-t-[#1D4ED8]' : 'border-t-2 border-t-amber-500';

          return `
            <div class="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col ${headerBorder}">
              <div class="px-4 py-3 bg-slate-50/70 border-b border-slate-200 space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="flex items-center gap-2">
                    <span class="px-2.5 py-0.5 rounded-full text-xs font-bold border ${accentBadge}">
                      ${isNew ? 'รถมือ 1 (NEW)' : 'รถมือ 2 (USED)'}
                    </span>
                    <span class="text-xs text-slate-500 tabular-nums">${list.length} งวด</span>
                  </div>
                  <div class="flex flex-wrap items-center gap-1.5">
                    ${
                      !isNew
                        ? `<button type="button" data-copy-new-to-used title="คัดลอกจำนวนงวดและค่าธรรมเนียมจากรถมือ 1 มาที่มือ 2"
                            class="btn-ghost btn-sm text-xs px-2 py-1">คัดลอกจากมือ 1</button>`
                        : ''
                    }
                    <button type="button" data-sort-cond="${cond}" title="เรียงจำนวนงวดจากน้อยไปมาก"
                      class="btn-ghost btn-sm text-xs px-2 py-1">เรียงงวด</button>
                    <button type="button" data-add-custom="${cond}" class="btn-secondary btn-sm text-xs">
                      <i data-lucide="plus" class="w-3.5 h-3.5"></i> เพิ่มงวด
                    </button>
                  </div>
                </div>

                <!-- Quick-add term pills -->
                <div class="flex flex-wrap items-center gap-1">
                  <span class="text-[11px] text-slate-400 mr-1">เพิ่มด่วน:</span>
                  ${QUICK_TERMS.map((t) => {
                    const added = existingSet.has(t);
                    return `
                      <button type="button" data-quick-term="${cond}:${t}" ${added ? 'disabled' : ''}
                        class="px-2 py-0.5 rounded-md text-[11px] font-semibold tabular-nums border transition ${
                          added
                            ? 'bg-slate-100 text-slate-400 border-slate-200 cursor-default'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-[#1D4ED8] hover:text-[#1D4ED8] hover:bg-blue-50/50 cursor-pointer'
                        }">
                        ${added ? `✓ ${t}` : `+${t}`}
                      </button>`;
                  }).join('')}
                </div>

                <!-- Quick bulk-apply fee/rate bar -->
                ${
                  list.length > 1
                    ? `<div class="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-200/70 text-[11px]">
                        <span class="text-slate-500">ตั้งค่าธรรมเนียมทุกงวด:</span>
                        <input type="number" min="0" step="1" data-bulk-fee-input="${cond}" data-ignore-dirty placeholder="เช่น 1200" class="w-24 px-2 py-1 rounded border border-slate-300 bg-white text-xs tabular-nums" />
                        <button type="button" data-bulk-fee-apply="${cond}" class="px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold">ใช้กับทุกงวด</button>
                      </div>`
                    : ''
                }
              </div>

              <div class="p-3 flex-1">
                ${
                  list.length
                    ? `<table class="w-full text-xs">
                        <thead>
                          <tr class="text-slate-500 border-b border-slate-200">
                            <th class="text-left pb-2 font-semibold w-24">จำนวนงวด (ด.)</th>
                            <th class="text-right pb-2 font-semibold">ดอกเบี้ย (%/ด.)</th>
                            <th class="text-right pb-2 font-semibold">ค่าธรรมเนียม (฿)</th>
                            <th class="w-9 pb-2"></th>
                          </tr>
                        </thead>
                        <tbody class="divide-y divide-slate-100">
                          ${list
                            .map((row, idx) => {
                              const isDup = dups.has(Number(row.termMonths));
                              return `
                              <tr class="${isDup ? 'bg-rose-50/60' : ''}">
                                <td class="py-1.5 pr-1.5">
                                  <input type="number" min="1" max="120" step="1" required
                                    data-rt="${cond}:${idx}:termMonths"
                                    value="${row.termMonths === '' ? '' : row.termMonths}"
                                    class="input-field py-1.5 px-2 text-xs font-semibold tabular-nums ${isDup ? 'input-error' : ''}"
                                    placeholder="เช่น 36" />
                                </td>
                                <td class="py-1.5 px-1.5">
                                  <input type="number" min="0" step="0.01" required
                                    data-rt="${cond}:${idx}:flatRateMonthly"
                                    value="${row.flatRateMonthly === '' ? '' : row.flatRateMonthly}"
                                    class="input-field py-1.5 px-2 text-xs text-right tabular-nums"
                                    placeholder="1.25" />
                                </td>
                                <td class="py-1.5 px-1.5">
                                  <input type="number" min="0" step="1" required
                                    data-rt="${cond}:${idx}:fee"
                                    value="${row.fee === '' ? '' : row.fee}"
                                    class="input-field py-1.5 px-2 text-xs text-right tabular-nums"
                                    placeholder="1200" />
                                </td>
                                <td class="py-1.5 pl-1 text-right">
                                  <button type="button" data-del-rt="${cond}:${idx}" title="ลบงวดนี้"
                                    class="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition">
                                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                                  </button>
                                </td>
                              </tr>`;
                            })
                            .join('')}
                        </tbody>
                      </table>`
                    : `<div class="py-8 text-center text-xs text-slate-400">
                        ยังไม่มีตารางงวดสำหรับ${isNew ? 'รถมือ 1' : 'รถมือ 2'}<br/>
                        กดปุ่ม <strong>+12 / +24 / +36</strong> หรือ <strong>+ เพิ่มงวด</strong> ด้านบนได้เลย
                      </div>`
                }
                ${
                  dups.size
                    ? `<div class="mt-2 text-[11px] text-rose-600 font-medium">พบจำนวนงวดซ้ำกัน: ${Array.from(dups).join(', ')} งวด กรุณาแก้ไขให้ไม่ซ้ำ</div>`
                    : ''
                }
              </div>
            </div>
          `;
        }

        function renderEditor() {
          editorHost.innerHTML = renderConditionSection('NEW') + renderConditionSection('USED');
          errBox.classList.add('hidden');

          editorHost.querySelectorAll('[data-rt]').forEach((inp) => {
            inp.addEventListener('input', () => {
              const [cond, idxStr, field] = inp.dataset.rt.split(':');
              const idx = Number(idxStr);
              if (!rateState[cond]?.[idx]) return;
              rateState[cond][idx][field] = inp.value === '' ? '' : Number(inp.value);
              if (field === 'termMonths') {
                // Re-check duplicates live without losing focus
                const dups = findDuplicateTerms(rateState[cond]);
                editorHost.querySelectorAll(`[data-rt^="${cond}:"][data-rt$=":termMonths"]`).forEach((el) => {
                  const i = Number(el.dataset.rt.split(':')[1]);
                  el.classList.toggle('input-error', dups.has(Number(rateState[cond][i]?.termMonths)));
                });
              }
            });
          });

          editorHost.querySelectorAll('[data-del-rt]').forEach((btn) => {
            btn.onclick = () => {
              const [cond, idxStr] = btn.dataset.delRt.split(':');
              rateState[cond].splice(Number(idxStr), 1);
              renderEditor();
            };
          });

          editorHost.querySelectorAll('[data-quick-term]').forEach((btn) => {
            btn.onclick = () => {
              const [cond, termStr] = btn.dataset.quickTerm.split(':');
              const term = Number(termStr);
              const list = rateState[cond];
              if (list.some((r) => Number(r.termMonths) === term)) return;
              const ref = list[list.length - 1] || {
                flatRateMonthly: cond === 'NEW' ? 1.19 : 1.55,
                fee: cond === 'NEW' ? 1200 : 1500,
              };
              list.push({
                termMonths: term,
                flatRateMonthly: Number(ref.flatRateMonthly || 0),
                fee: Number(ref.fee || 0),
              });
              list.sort((a, b) => Number(a.termMonths || 0) - Number(b.termMonths || 0));
              renderEditor();
            };
          });

          editorHost.querySelectorAll('[data-add-custom]').forEach((btn) => {
            btn.onclick = () => {
              const cond = btn.dataset.addCustom;
              const list = rateState[cond];
              const last = list[list.length - 1];
              const nextTerm = last && Number(last.termMonths) > 0 ? Math.min(120, Number(last.termMonths) + 12) : 12;
              list.push({
                termMonths: list.some((r) => Number(r.termMonths) === nextTerm) ? '' : nextTerm,
                flatRateMonthly: last ? Number(last.flatRateMonthly || 0) : cond === 'NEW' ? 1.19 : 1.55,
                fee: last ? Number(last.fee || 0) : cond === 'NEW' ? 1200 : 1500,
              });
              renderEditor();
              const inputs = editorHost.querySelectorAll(`[data-rt^="${cond}:"][data-rt$=":termMonths"]`);
              inputs[inputs.length - 1]?.focus();
            };
          });

          editorHost.querySelectorAll('[data-sort-cond]').forEach((btn) => {
            btn.onclick = () => {
              const cond = btn.dataset.sortCond;
              rateState[cond].sort((a, b) => Number(a.termMonths || 999) - Number(b.termMonths || 999));
              renderEditor();
            };
          });

          editorHost.querySelectorAll('[data-bulk-fee-apply]').forEach((btn) => {
            btn.onclick = () => {
              const cond = btn.dataset.bulkFeeApply;
              const valInp = editorHost.querySelector(`[data-bulk-fee-input="${cond}"]`);
              if (!valInp || valInp.value === '') {
                toast('กรุณากรอกค่าธรรมเนียมที่ต้องการก่อนกดใช้งาน', 'warning');
                valInp?.focus();
                return;
              }
              const feeVal = Math.max(0, Number(valInp.value));
              rateState[cond].forEach((r) => { r.fee = feeVal; });
              renderEditor();
              toast(`ปรับค่าธรรมเนียมรถ${cond === 'NEW' ? 'มือ 1' : 'มือ 2'} ทุกงวดเป็น ฿${fmtInt(feeVal)} แล้ว`);
            };
          });

          editorHost.querySelector('[data-copy-new-to-used]')?.addEventListener('click', () => {
            if (!rateState.NEW.length) {
              toast('ยังไม่มีรายการในตารางรถมือ 1 ให้คัดลอก', 'warning');
              return;
            }
            rateState.USED = rateState.NEW.map((r) => ({ ...r }));
            renderEditor();
            toast('คัดลอกตารางจากรถมือ 1 มาที่รถมือ 2 เรียบร้อย — ปรับดอกเบี้ยและค่าธรรมเนียมต่อได้เลย');
          });

          refreshIcons();
        }

        renderEditor();

        ov.querySelector('#f-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          errBox.classList.add('hidden');
          const fd = new FormData(e.target);

          // Validate both NEW and USED rate tables
          const combined = [];
          for (const cond of ['NEW', 'USED']) {
            const seen = new Set();
            for (const row of rateState[cond]) {
              const t = Number(row.termMonths);
              const rate = Number(row.flatRateMonthly);
              const fee = Number(row.fee);
              if (!Number.isInteger(t) || t < 1 || t > 120) {
                errBox.textContent = `จำนวนงวดในกลุ่มรถ${cond === 'NEW' ? 'มือ 1' : 'มือ 2'} ต้องเป็นจำนวนเต็มระหว่าง 1 ถึง 120 เดือน`;
                errBox.classList.remove('hidden');
                return;
              }
              if (seen.has(t)) {
                errBox.textContent = `พบจำนวนงวดซ้ำกันในกลุ่มรถ${cond === 'NEW' ? 'มือ 1' : 'มือ 2'}: ${t} งวด กรุณาแก้ไขก่อนบันทึก`;
                errBox.classList.remove('hidden');
                renderEditor();
                return;
              }
              if (!Number.isFinite(rate) || rate < 0 || !Number.isFinite(fee) || fee < 0) {
                errBox.textContent = `ดอกเบี้ยและค่าธรรมเนียมของ ${t} งวด (${cond === 'NEW' ? 'มือ 1' : 'มือ 2'}) ต้องมากกว่าหรือเท่ากับ 0`;
                errBox.classList.remove('hidden');
                return;
              }
              seen.add(t);
              combined.push({ condition: cond, termMonths: t, flatRateMonthly: rate, fee });
            }
          }

          try {
            const payload = {
              name: String(fd.get('name') || '').trim(),
              contactInfo: String(fd.get('contactInfo') || '').trim(),
              taxId: String(fd.get('taxId') || '').trim(),
              address: String(fd.get('address') || '').trim(),
              rateTables: combined,
            };
            if (isEdit) {
              payload.isActive = ov.querySelector('[name="isActive"]')?.checked ?? true;
            }
            const r = isEdit
              ? await api.put(`/api/finance-companies/${f._id}`, payload)
              : await api.post('/api/finance-companies', payload);
            toast(r.message);
            close();
            load();
          } catch (err) {
            errBox.textContent = err.message;
            errBox.classList.remove('hidden');
            toast(err.message, 'error');
          }
        });
      },
    });
  }

  function openServiceCatalogModal(item = null) {
    const isEdit = Boolean(item);
    openModal({
      title: isEdit ? `แก้ไขรายการค่าบริการ — ${item.code}` : 'เพิ่มรายการค่าบริการช่างมาตรฐาน',
      size: 'md',
      bodyHtml: `
        <form id="srv-cat-form" class="grid grid-cols-2 gap-3 text-sm">
          <div>
            <label class="form-label">รหัสบริการ *</label>
            <input name="code" required value="${escapeHtml(item?.code || '')}" class="input-field uppercase font-mono" placeholder="SRV-OIL-03" />
          </div>
          <div>
            <label class="form-label">หมวดบริการ *</label>
            <select name="category" class="input-field">
              ${Object.entries(SERVICE_CATEGORY_LABELS)
                .map(
                  ([k, lbl]) =>
                    `<option value="${k}" ${(item?.category || 'MAINTENANCE') === k ? 'selected' : ''}>${escapeHtml(lbl)}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="col-span-2">
            <label class="form-label">ชื่อรายการบริการ *</label>
            <input name="name" required value="${escapeHtml(item?.name || '')}" class="input-field" placeholder="เช่น เปลี่ยนถ่ายน้ำมันเครื่อง + ตรวจเช็ก 15 จุด" />
          </div>
          <div>
            <label class="form-label">ราคามาตรฐาน (บาท) *</label>
            <input type="number" name="standardPrice" min="0" step="1" required value="${item?.standardPrice ?? 150}" class="input-field tabular-nums" />
          </div>
          <div>
            <label class="form-label">เวลาโดยประมาณ (นาที)</label>
            <input type="number" name="estimatedMinutes" min="0" value="${item?.estimatedMinutes ?? 30}" class="input-field tabular-nums" />
          </div>
          <div class="col-span-2">
            <label class="form-label">รายละเอียด / ขอบเขตงาน</label>
            <textarea name="description" rows="2" class="input-field" placeholder="รายละเอียดเพิ่มเติมของรายการบริการนี้">${escapeHtml(item?.description || '')}</textarea>
          </div>
          ${
            isEdit
              ? `<div class="col-span-2">
                  <label class="inline-flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                    <input type="checkbox" name="isActive" ${item.isActive !== false ? 'checked' : ''} class="rounded border-slate-300" />
                    เปิดใช้งานรายการบริการนี้ในหน้าใบงานช่าง
                  </label>
                </div>`
              : ''
          }
        </form>
      `,
      footerHtml: `<button type="button" data-close-modal class="btn-secondary">ยกเลิก</button><button type="submit" form="srv-cat-form" class="btn-primary">บันทึกรายการบริการ</button>`,
      onMount(ov, close) {
        ov.querySelector('#srv-cat-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            const payload = {
              code: String(fd.get('code') || '').trim().toUpperCase(),
              name: String(fd.get('name') || '').trim(),
              category: fd.get('category'),
              standardPrice: Number(fd.get('standardPrice') || 0),
              estimatedMinutes: Number(fd.get('estimatedMinutes') || 0),
              description: String(fd.get('description') || '').trim(),
              isActive: isEdit ? ov.querySelector('[name="isActive"]')?.checked ?? true : true,
            };
            const r = isEdit
              ? await api.put(`/api/service-catalog/${item._id}`, payload)
              : await api.post('/api/service-catalog', payload);
            toast(r.message);
            close();
            load();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  }

  function renderTabShell() {
    let tabContentShell = '<div id="masters-data-box"></div>';

    if (tab === 'models') {
      tabContentShell = `
        <div class="card overflow-hidden">
          <div class="px-5 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-display text-sm font-semibold">ข้อมูลรุ่นรถมาตรฐาน Honda &amp; Yamaha ในประเทศไทย (<span id="masters-count">0</span> รุ่น)</h3>
            <div class="flex flex-wrap items-center gap-2">
              <select id="m-brand-filter" class="input-field w-36 py-1.5 text-xs">
                <option value="">ทุกยี่ห้อ</option>
                <option value="HONDA" ${modelFilter.brand === 'HONDA' ? 'selected' : ''}>HONDA</option>
                <option value="YAMAHA" ${modelFilter.brand === 'YAMAHA' ? 'selected' : ''}>YAMAHA</option>
              </select>
              <input id="m-search-input" type="search" value="${escapeHtml(modelFilter.search)}" placeholder="ค้นหารุ่นรถ, รุ่นย่อย, รหัสรุ่น..." class="input-field w-60 py-1.5 text-xs" />
              ${canEditModels ? `<button id="btn-add-model" class="btn-primary btn-sm">+ เพิ่มรุ่นรถ</button>` : ''}
            </div>
          </div>
          <div id="masters-data-box" class="overflow-x-auto"></div>
        </div>
      `;
    } else if (tab === 'suppliers' && canViewSuppliers) {
      tabContentShell = `
        <div class="card overflow-hidden">
          <div class="px-5 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-display text-sm font-semibold">ฐานข้อมูลคู่ค้า / ดีลเลอร์ / ผู้จำหน่ายอะไหล่ (<span id="masters-count">0</span> ราย)</h3>
            <div class="flex flex-wrap items-center gap-2">
              <select id="s-cat-filter" class="input-field w-44 py-1.5 text-xs">
                <option value="">ทุกหมวดคู่ค้า</option>
                <option value="BIKE_DEALER" ${supplierFilter.category === 'BIKE_DEALER' ? 'selected' : ''}>ดีลเลอร์รถใหม่</option>
                <option value="PARTS" ${supplierFilter.category === 'PARTS' ? 'selected' : ''}>ผู้จำหน่ายอะไหล่/ชุดแต่ง</option>
                <option value="USED_SELLER" ${supplierFilter.category === 'USED_SELLER' ? 'selected' : ''}>ผู้ค้ารถมือ 2 / ประมูล</option>
              </select>
              <input id="s-search-input" type="search" value="${escapeHtml(supplierFilter.search)}" placeholder="ค้นหาชื่อคู่ค้า, เบอร์โทร..." class="input-field w-56 py-1.5 text-xs" />
              ${canEditSuppliers ? `<button id="btn-add-sup" class="btn-primary btn-sm">+ เพิ่มคู่ค้าใหม่</button>` : ''}
            </div>
          </div>
          <div id="masters-data-box" class="overflow-x-auto"></div>
        </div>
      `;
    } else if (tab === 'services') {
      tabContentShell = `
        <div class="card overflow-hidden">
          <div class="px-5 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-display text-sm font-semibold">รายการค่าบริการช่างมาตรฐาน (<span id="masters-count">0</span> รายการ)</h3>
            <div class="flex flex-wrap items-center gap-2">
              <select id="srv-cat-filter" class="input-field w-48 py-1.5 text-xs">
                <option value="">ทุกหมวดงานบริการ</option>
                ${Object.entries(SERVICE_CATEGORY_LABELS)
                  .map(
                    ([k, lbl]) =>
                      `<option value="${k}" ${serviceFilter.category === k ? 'selected' : ''}>${escapeHtml(lbl)}</option>`
                  )
                  .join('')}
              </select>
              <input id="srv-search-input" type="search" value="${escapeHtml(serviceFilter.search)}" placeholder="ค้นหารหัส, ชื่อรายการบริการ..." class="input-field w-56 py-1.5 text-xs" />
              ${canEditServices ? `<button id="btn-add-srv" class="btn-primary btn-sm">+ เพิ่มรายการบริการ</button>` : ''}
            </div>
          </div>
          <div id="masters-data-box" class="overflow-x-auto"></div>
        </div>
      `;
    }

    container.innerHTML = `
      <div class="space-y-4">
        <div class="inline-flex flex-wrap rounded-xl bg-white border border-slate-200 p-1 gap-1">
          <button type="button" data-mtab="models" class="px-3.5 py-2 rounded-lg text-sm font-semibold ${tab === 'models' ? 'bg-[#0F172A] text-white' : 'text-slate-600 hover:bg-slate-100'}">รุ่นรถ Honda/Yamaha</button>
          <button type="button" data-mtab="services" class="px-3.5 py-2 rounded-lg text-sm font-semibold ${tab === 'services' ? 'bg-[#0F172A] text-white' : 'text-slate-600 hover:bg-slate-100'}">แคตตาล็อกบริการ</button>
          <button type="button" data-mtab="finances" class="px-3.5 py-2 rounded-lg text-sm font-semibold ${tab === 'finances' ? 'bg-[#0F172A] text-white' : 'text-slate-600 hover:bg-slate-100'}">ไฟแนนซ์ &amp; ตารางดอกเบี้ย</button>
          ${canViewSuppliers ? `<button type="button" data-mtab="suppliers" class="px-3.5 py-2 rounded-lg text-sm font-semibold ${tab === 'suppliers' ? 'bg-[#0F172A] text-white' : 'text-slate-600 hover:bg-slate-100'}">คู่ค้า / ดีลเลอร์</button>` : ''}
          <button type="button" data-mtab="settings" class="px-3.5 py-2 rounded-lg text-sm font-semibold ${tab === 'settings' ? 'bg-[#0F172A] text-white' : 'text-slate-600 hover:bg-slate-100'}">ข้อมูลร้าน &amp; ผู้มีอำนาจลงนาม</button>
        </div>
        ${tabContentShell}
      </div>
    `;

    container.querySelectorAll('[data-mtab]').forEach((b) => {
      b.onclick = () => {
        tab = b.dataset.mtab;
        renderTabShell();
        load();
      };
    });

    if (tab === 'models') {
      bindLiveSearch(container.querySelector('#m-search-input'), (val) => {
        modelFilter.search = val;
        load();
      });
      container.querySelector('#m-brand-filter')?.addEventListener('change', (e) => {
        modelFilter.brand = e.target.value;
        load();
      });
      container.querySelector('#btn-add-model')?.addEventListener('click', () => openModelModal(null));
    } else if (tab === 'suppliers') {
      bindLiveSearch(container.querySelector('#s-search-input'), (val) => {
        supplierFilter.search = val;
        load();
      });
      container.querySelector('#s-cat-filter')?.addEventListener('change', (e) => {
        supplierFilter.category = e.target.value;
        load();
      });
      container.querySelector('#btn-add-sup')?.addEventListener('click', () => openSupplierModal(null));
    } else if (tab === 'services') {
      bindLiveSearch(container.querySelector('#srv-search-input'), (val) => {
        serviceFilter.search = val;
        load();
      });
      container.querySelector('#srv-cat-filter')?.addEventListener('change', (e) => {
        serviceFilter.category = e.target.value;
        load();
      });
      container.querySelector('#btn-add-srv')?.addEventListener('click', () => openServiceCatalogModal(null));
    }
    refreshIcons();
  }

  async function load() {
    const seq = ++reqSeq;
    const dataBox = container.querySelector('#masters-data-box');
    const countEl = container.querySelector('#masters-count');
    if (!dataBox) return;

    if (tab === 'models') {
      const res = await api.get('/api/bike-models', modelFilter);
      if (seq !== reqSeq || tab !== 'models') return;
      const rows = res.data || [];
      currentRows = rows;
      if (countEl) countEl.textContent = rows.length;
      dataBox.innerHTML = `
        <table class="data-table">
          <thead><tr><th>ยี่ห้อ</th><th>รหัสรุ่น</th><th>ชื่อรุ่น / รุ่นย่อย</th><th class="text-right">ซีซี</th><th>สีมาตรฐาน</th><th class="text-right">ราคากลาง (บาท)</th>${canEditModels ? '<th class="text-right">จัดการ</th>' : ''}</tr></thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map(
                      (m) => `
              <tr>
                <td class="font-semibold"><span class="px-2 py-0.5 rounded text-xs font-bold ${m.brand === 'HONDA' ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-blue-50 text-blue-700 border border-blue-200'}">${escapeHtml(m.brand)}</span></td>
                <td class="text-xs tabular-nums whitespace-nowrap">${escapeHtml(m.modelCode)}</td>
                <td><strong>${escapeHtml(m.modelName)}</strong> <span class="text-xs text-slate-500">${escapeHtml(m.subModel || '')}</span></td>
                <td class="text-right tabular-nums whitespace-nowrap">${m.cc} cc</td>
                <td class="text-xs text-slate-600">${escapeHtml((m.colors || []).join(', '))}</td>
                <td class="text-right tabular-nums font-semibold whitespace-nowrap">฿${fmtMoney(m.standardPrice)}</td>
                ${canEditModels ? `<td class="text-right whitespace-nowrap"><button type="button" data-edit-model="${m._id}" class="btn-secondary btn-sm">แก้ไข</button></td>` : ''}
              </tr>
            `
                    )
                    .join('')
                : `<tr><td colspan="${canEditModels ? 7 : 6}" class="text-center py-8 text-slate-400">ไม่พบข้อมูลรุ่นรถที่ตรงกับเงื่อนไข</td></tr>`
            }
          </tbody>
        </table>
      `;
      dataBox.querySelectorAll('[data-edit-model]').forEach((b) => {
        b.onclick = () => openModelModal(currentRows.find((x) => x._id === b.dataset.editModel));
      });
    } else if (tab === 'finances') {
      const res = await api.get('/api/finance-companies');
      if (seq !== reqSeq || tab !== 'finances') return;
      const rows = res.data || [];
      currentRows = rows;
      dataBox.innerHTML = `
        <div class="space-y-3">
          <div class="flex items-center justify-between">
            <h3 class="font-display text-sm font-semibold text-slate-800">บริษัทไฟแนนซ์เช่าซื้อรถจักรยานยนต์ในประเทศไทย (${rows.length} แห่ง)</h3>
            ${canEditFinances ? `<button id="btn-add-fin" class="btn-primary btn-sm">+ เพิ่มบริษัทไฟแนนซ์ภายนอก</button>` : ''}
          </div>
          ${rows
            .map((f) => {
              const newRates = (f.rateTables || [])
                .filter((r) => r.condition === 'NEW')
                .sort((a, b) => a.termMonths - b.termMonths);
              const usedRates = (f.rateTables || [])
                .filter((r) => r.condition === 'USED')
                .sort((a, b) => a.termMonths - b.termMonths);
              const renderGroup = (label, toneCls, list) => `
                <div class="space-y-1.5">
                  <div class="text-[11px] font-bold ${toneCls}">${label} (${list.length} งวด)</div>
                  ${
                    list.length
                      ? `<div class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-2 text-xs tabular-nums">
                          ${list
                            .map(
                              (rt) => `
                            <div class="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                              <div class="font-semibold text-slate-700">${fmtInt(rt.termMonths)} งวด</div>
                              <div class="text-slate-900 font-bold text-sm mt-0.5">${Number(rt.flatRateMonthly).toFixed(2)}% <span class="text-[10px] font-normal text-slate-500">/ด.</span></div>
                              <div class="text-[11px] text-slate-500 mt-0.5">ค่าธรรมเนียม ฿${fmtInt(rt.fee)}</div>
                            </div>`
                            )
                            .join('')}
                        </div>`
                      : `<div class="text-xs text-slate-400 italic">ยังไม่ได้กำหนดตารางดอกเบี้ย</div>`
                  }
                </div>
              `;
              return `
            <div class="card p-4 space-y-3 ${f.isActive === false ? 'opacity-65' : ''}">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div class="flex items-center gap-2">
                    <span class="font-display font-semibold text-slate-900">${escapeHtml(f.name)}</span>
                    ${f.isActive === false ? statusBadge('CANCELLED', 'ปิดใช้งาน') : ''}
                  </div>
                  <div class="text-xs text-slate-500">${escapeHtml(f.contactInfo || '-')} • เลขผู้เสียภาษี: ${escapeHtml(f.taxId || '-')}</div>
                  ${f.address ? `<div class="text-xs text-slate-400 mt-0.5">${escapeHtml(f.address)}</div>` : ''}
                </div>
                ${
                  canEditFinances
                    ? `<button type="button" data-edit-fin="${f._id}" class="btn-secondary btn-sm">
                        <i data-lucide="sliders-horizontal" class="w-3.5 h-3.5"></i> ปรับตารางดอกเบี้ย / แก้ไข
                      </button>`
                    : ''
                }
              </div>
              <div class="grid grid-cols-1 xl:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                ${renderGroup('รถมือ 1 (NEW)', 'text-[#1D4ED8]', newRates)}
                ${renderGroup('รถมือ 2 (USED)', 'text-amber-700', usedRates)}
              </div>
            </div>
          `;
            })
            .join('')}
        </div>
      `;
      dataBox.querySelector('#btn-add-fin')?.addEventListener('click', () => openFinanceModal(null));
      dataBox.querySelectorAll('[data-edit-fin]').forEach((b) => {
        b.onclick = () => openFinanceModal(currentRows.find((x) => x._id === b.dataset.editFin));
      });
    } else if (tab === 'suppliers' && canViewSuppliers) {
      const res = await api.get('/api/suppliers', supplierFilter);
      if (seq !== reqSeq || tab !== 'suppliers') return;
      const rows = res.data || [];
      currentRows = rows;
      if (countEl) countEl.textContent = rows.length;
      dataBox.innerHTML = `
        <table class="data-table">
          <thead><tr><th>ชื่อคู่ค้า</th><th>หมวดคู่ค้า</th><th>ผู้ติดต่อ / เบอร์โทร</th><th>เลขผู้เสียภาษี</th><th>ที่อยู่</th>${canEditSuppliers ? '<th class="text-right">จัดการ</th>' : ''}</tr></thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map(
                      (s) => `<tr><td class="font-semibold">${escapeHtml(s.name)}</td><td class="text-xs whitespace-nowrap">${escapeHtml(SUPPLIER_CATEGORY_LABELS[s.category] || s.category)}</td><td class="text-xs">${escapeHtml(s.contactPerson || '-')} • ${escapeHtml(s.phone)}</td><td class="text-xs tabular-nums">${escapeHtml(s.taxId || '-')}</td><td class="text-xs text-slate-600">${escapeHtml(s.address || '-')}</td>${canEditSuppliers ? `<td class="text-right whitespace-nowrap"><button type="button" data-edit-sup="${s._id}" class="btn-secondary btn-sm">แก้ไข</button></td>` : ''}</tr>`
                    )
                    .join('')
                : `<tr><td colspan="${canEditSuppliers ? 6 : 5}" class="text-center py-8 text-slate-400">ไม่พบข้อมูลคู่ค้า</td></tr>`
            }
          </tbody>
        </table>
      `;
      dataBox.querySelectorAll('[data-edit-sup]').forEach((b) => {
        b.onclick = () => openSupplierModal(currentRows.find((x) => x._id === b.dataset.editSup));
      });
    } else if (tab === 'services') {
      const res = await api.get('/api/service-catalog', serviceFilter);
      if (seq !== reqSeq || tab !== 'services') return;
      const rows = res.data || [];
      currentRows = rows;
      if (countEl) countEl.textContent = rows.length;
      dataBox.innerHTML = `
        <table class="data-table">
          <thead>
            <tr>
              <th>รหัส</th>
              <th>ชื่อรายการบริการ / รายละเอียด</th>
              <th>หมวดบริการ</th>
              <th class="text-right">เวลาโดยประมาณ</th>
              <th class="text-right">ราคามาตรฐาน</th>
              <th>สถานะ</th>
              ${canEditServices ? '<th class="text-right">จัดการ</th>' : ''}
            </tr>
          </thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map(
                      (s) => `
                <tr class="${s.isActive === false ? 'opacity-60 bg-slate-50' : ''}">
                  <td class="font-mono text-xs font-semibold text-[#1D4ED8] whitespace-nowrap">${escapeHtml(s.code)}</td>
                  <td>
                    <div class="font-semibold text-slate-900">${escapeHtml(s.name)}</div>
                    ${s.description ? `<div class="text-xs text-slate-500">${escapeHtml(s.description)}</div>` : ''}
                  </td>
                  <td class="text-xs whitespace-nowrap">${escapeHtml(SERVICE_CATEGORY_LABELS[s.category] || s.category)}</td>
                  <td class="text-right tabular-nums text-xs text-slate-600 whitespace-nowrap">${fmtInt(s.estimatedMinutes || 0)} นาที</td>
                  <td class="text-right tabular-nums font-bold text-slate-900 whitespace-nowrap">฿${fmtMoney(s.standardPrice)}</td>
                  <td class="whitespace-nowrap">${s.isActive !== false ? statusBadge('APPROVED', 'เปิดใช้งาน') : statusBadge('REJECTED', 'ปิดใช้งาน')}</td>
                  ${canEditServices ? `<td class="text-right whitespace-nowrap"><button type="button" data-edit-srv="${s._id}" class="btn-secondary btn-sm">แก้ไข</button></td>` : ''}
                </tr>
              `
                    )
                    .join('')
                : `<tr><td colspan="${canEditServices ? 7 : 6}" class="text-center py-8 text-slate-400">ไม่พบรายการค่าบริการ</td></tr>`
            }
          </tbody>
        </table>
      `;
      dataBox.querySelectorAll('[data-edit-srv]').forEach((b) => {
        b.onclick = () => openServiceCatalogModal(currentRows.find((x) => x._id === b.dataset.editSrv));
      });
    } else if (tab === 'settings') {
      const res = await api.get('/api/settings');
      if (seq !== reqSeq || tab !== 'settings') return;
      const { shopProfile: sp, driveStatus: ds } = res.data;
      const op = sp.ownerParty || {};
      const oa = op.addressDetail || {};
      const dis = !isMgmt ? 'disabled' : '';
      dataBox.innerHTML = `
        <div class="space-y-5">
          <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <form id="shop-settings-form" class="card p-5 space-y-3 text-sm">
              <h3 class="font-display font-semibold text-slate-900">ข้อมูลหัวเอกสาร A4 โชว์รูม BW MOTOR</h3>
              <div><label class="form-label">ชื่อบริษัท / โชว์รูม</label><input name="shopName" value="${escapeHtml(sp.shopName)}" ${dis} class="input-field" /></div>
              <div class="grid grid-cols-2 gap-3">
                <div><label class="form-label">สาขา</label><input name="branchName" value="${escapeHtml(sp.branchName || '')}" ${dis} class="input-field" /></div>
                <div><label class="form-label">เลขประจำตัวผู้เสียภาษี</label><input name="taxId" value="${escapeHtml(sp.taxId || '')}" ${dis} class="input-field tabular-nums" /></div>
              </div>
              <div><label class="form-label">เบอร์โทรศัพท์</label><input name="phone" value="${escapeHtml(sp.phone || '')}" ${dis} class="input-field" /></div>
              <div><label class="form-label">ที่อยู่โชว์รูม</label><textarea name="address" rows="2" ${dis} class="input-field">${escapeHtml(sp.address || '')}</textarea></div>
              <div class="grid grid-cols-2 gap-3">
                <div><label class="form-label">เกณฑ์แจ้งเตือนรถค้างสต็อก (วัน)</label><input type="number" name="agingThresholdDays" value="${sp.agingThresholdDays || 45}" ${dis} class="input-field tabular-nums" /></div>
                <div><label class="form-label">วันหมดอายุใบจองเริ่มต้น (วัน)</label><input type="number" name="reservationDefaultDays" value="${sp.reservationDefaultDays || 7}" ${dis} class="input-field tabular-nums" /></div>
              </div>
              ${isMgmt ? `<div class="text-right pt-2"><button type="submit" class="btn-primary">บันทึกการตั้งค่าร้าน</button></div>` : ''}
            </form>

            <div class="card p-5 space-y-3 text-sm">
              <h3 class="font-display font-semibold text-slate-900">สถานะการจัดเก็บรูปภาพ (Google Drive OAuth2)</h3>
              <div class="p-4 rounded-xl border ${ds.configured ? 'bg-emerald-50 border-emerald-200 text-emerald-900' : 'bg-amber-50 border-amber-200 text-amber-900'}">
                <div class="font-bold flex items-center gap-2">
                  <i data-lucide="${ds.configured ? 'cloud-check' : 'cloud-off'}" class="w-5 h-5"></i>
                  ${ds.configured ? 'เชื่อมต่อ Google Drive สำเร็จ' : 'โหมดสำรอง (MongoDB Binary Fallback)'}
                </div>
                <p class="text-xs mt-1.5 leading-relaxed">${escapeHtml(ds.message)}</p>
              </div>
              <div class="text-xs text-slate-600 space-y-1.5 bg-slate-50 p-3.5 rounded-lg border border-slate-200 leading-relaxed">
                <div class="font-semibold text-slate-800">โครงสร้างโฟลเดอร์อัตโนมัติบน Google Drive (ตรงตามชื่อช่องอัปโหลด):</div>
                <div>• <code>${escapeHtml(ds.rootFolder)}/คลังรถ/{VIN}/รูปถ่ายรถ</code></div>
                <div>• <code>${escapeHtml(ds.rootFolder)}/ใบที่ 1 ประเมินรับซื้อมือ 2/{DocNo}/รูปถ่ายสภาพรถรอบคัน-จุดตำหนิ</code></div>
                <div>• <code>${escapeHtml(ds.rootFolder)}/ใบที่ 2 เตรียมรถและQC/{DocNo}/รูปก่อนเตรียมรถ</code></div>
                <div>• <code>${escapeHtml(ds.rootFolder)}/ใบที่ 2 เตรียมรถและQC/{DocNo}/รูปหลังเตรียมรถ-QC</code></div>
                <div>• <code>${escapeHtml(ds.rootFolder)}/ใบที่ 4 ส่งมอบรถ/{DocNo}/รูปถ่ายส่งมอบรถกับลูกค้า</code></div>
                <div>• <code>${escapeHtml(ds.rootFolder)}/ใบงานศูนย์บริการ/{JobNo}/รูปก่อนซ่อม-แต่ง</code></div>
                <div>• <code>${escapeHtml(ds.rootFolder)}/ใบงานศูนย์บริการ/{JobNo}/รูปหลังซ่อม-QC</code></div>
                <div>• <code>${escapeHtml(ds.rootFolder)}/การเงินและบัญชี/{DocNo}/สลิปรับเงิน</code></div>
                <div>• <code>${escapeHtml(ds.rootFolder)}/การเงินและบัญชี/{DocNo}/สลิปหลักฐานชำระเงิน</code></div>
              </div>
            </div>
          </div>

          <!-- ข้อมูลผู้ซื้อ-ผู้ขาย (เจ้าของโชว์รูม) -->
          <form id="owner-party-form" class="card p-5 space-y-4 text-sm">
            <div class="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
              <div>
                <h3 class="font-display font-semibold text-slate-900">ข้อมูลผู้ซื้อ-ผู้ขาย (ข้อมูลเจ้าของโชว์รูม)</h3>
                <p class="text-xs text-slate-500 mt-0.5">กำหนดข้อมูลเจ้าของโชว์รูมสำหรับใช้เป็นข้อมูลฝั่งผู้ซื้อ (รับซื้อรถเข้า) หรือฝั่งผู้ขาย (ขายรถออก) ในสัญญาซื้อขายและแบบคำขอโอน</p>
              </div>
              ${
                isMgmt
                  ? `<button type="button" id="btn-owner-read-sc" class="btn-secondary btn-sm text-[#1D4ED8] border-blue-200 hover:bg-blue-50">
                      <i data-lucide="credit-card" class="w-4 h-4"></i> อ่านบัตรประชาชน
                    </button>`
                  : ''
              }
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-6 gap-3">
              <div>
                <label class="form-label">คำนำหน้า</label>
                <input name="op_prefix" list="op-prefix-list" value="${escapeHtml(op.prefix || '')}" ${dis} class="input-field" placeholder="นาย / นาง / นางสาว" />
                <datalist id="op-prefix-list">
                  <option value="นาย"></option>
                  <option value="นาง"></option>
                  <option value="นางสาว"></option>
                </datalist>
              </div>
              <div class="sm:col-span-3">
                <label class="form-label">ชื่อ-นามสกุล (เจ้าของโชว์รูม)</label>
                <input name="op_fullName" value="${escapeHtml(op.fullName || '')}" ${dis} class="input-field" placeholder="กรอกชื่อ-นามสกุล" />
              </div>
              <div>
                <label class="form-label">อายุ (ปี)</label>
                <input type="number" name="op_age" min="0" max="130" value="${op.age ?? ''}" ${dis} class="input-field tabular-nums" placeholder="อายุ" />
              </div>
              <div>
                <label class="form-label">สัญชาติ</label>
                <input name="op_nationality" value="${escapeHtml(op.nationality || '')}" ${dis} class="input-field" placeholder="เช่น ไทย" />
              </div>

              <div class="sm:col-span-2">
                <label class="form-label">เลขบัตรประจำตัวประชาชน</label>
                <input name="op_idCardNo" value="${escapeHtml(op.idCardNo || '')}" ${dis} class="input-field tabular-nums" placeholder="เลขบัตรประชาชน 13 หลัก" />
              </div>
              <div class="sm:col-span-2">
                <label class="form-label">บัตรออกให้โดย</label>
                <input name="op_idCardIssuedBy" value="${escapeHtml(op.idCardIssuedBy || '')}" ${dis} class="input-field" placeholder="เช่น อำเภอเมือง / เขต..." />
              </div>
              <div class="sm:col-span-2">
                <label class="form-label">เบอร์โทรศัพท์</label>
                <input name="op_phone" value="${escapeHtml(op.phone || '')}" ${dis} class="input-field tabular-nums" placeholder="08x-xxx-xxxx" />
              </div>
            </div>

            <div class="pt-2 border-t border-slate-100 space-y-3">
              <div class="text-xs font-semibold text-slate-600">ที่อยู่เจ้าของโชว์รูม (ตามบัตรประชาชน / สำหรับสัญญาและใบคำขอโอน)</div>
              <div class="grid grid-cols-2 sm:grid-cols-6 gap-3">
                <div>
                  <label class="form-label">บ้านเลขที่</label>
                  <input name="op_houseNo" value="${escapeHtml(oa.houseNo || '')}" ${dis} class="input-field" placeholder="บ้านเลขที่" />
                </div>
                <div>
                  <label class="form-label">หมู่ที่</label>
                  <input name="op_moo" value="${escapeHtml(oa.moo || '')}" ${dis} class="input-field" placeholder="หมู่ที่" />
                </div>
                <div class="col-span-2">
                  <label class="form-label">ตรอก / ซอย</label>
                  <input name="op_soi" value="${escapeHtml(oa.soi || '')}" ${dis} class="input-field" placeholder="ตรอก/ซอย" />
                </div>
                <div class="col-span-2">
                  <label class="form-label">ถนน</label>
                  <input name="op_road" value="${escapeHtml(oa.road || '')}" ${dis} class="input-field" placeholder="ถนน" />
                </div>

                <div class="col-span-2">
                  <label class="form-label">ตำบล / แขวง</label>
                  <input name="op_subDistrict" value="${escapeHtml(oa.subDistrict || '')}" ${dis} class="input-field" placeholder="ตำบล/แขวง" />
                </div>
                <div class="col-span-2">
                  <label class="form-label">อำเภอ / เขต</label>
                  <input name="op_district" value="${escapeHtml(oa.district || '')}" ${dis} class="input-field" placeholder="อำเภอ/เขต" />
                </div>
                <div class="col-span-2">
                  <label class="form-label">จังหวัด</label>
                  <input name="op_province" value="${escapeHtml(oa.province || '')}" ${dis} class="input-field" placeholder="จังหวัด" />
                </div>
              </div>

              <div>
                <label class="form-label">สถานที่ทำสัญญา (จัดทำขึ้น ณ ...)</label>
                <input name="op_contractPlace" value="${escapeHtml(op.contractPlace || '')}" ${dis} class="input-field" placeholder="เช่น โชว์รูม บีดับบลิว มอเตอร์ (BW MOTOR)" />
              </div>
            </div>

            ${
              isMgmt
                ? `<div class="text-right pt-2 border-t border-slate-100">
                    <button type="submit" class="btn-primary">บันทึกข้อมูลผู้ซื้อ-ผู้ขาย</button>
                  </div>`
                : ''
            }
          </form>
        </div>
      `;

      dataBox.querySelector('#shop-settings-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const r = await api.put('/api/settings', Object.fromEntries(new FormData(e.target)));
          toast(r.message);
        } catch (err) {
          toast(err.message, 'error');
        }
      });

      const ownerForm = dataBox.querySelector('#owner-party-form');
      const ownerReadBtn = dataBox.querySelector('#btn-owner-read-sc');
      if (ownerReadBtn && ownerForm) {
        ownerReadBtn.addEventListener('click', async () => {
          ownerReadBtn.disabled = true;
          try {
            const card = await readThaiIdCard();
            const set = (name, val) => {
              const el = ownerForm.querySelector(`[name="${name}"]`);
              if (el && val !== undefined && val !== null) el.value = val;
            };
            set('op_prefix', card.prefix || '');
            set('op_fullName', card.nameWithoutPrefix || card.fullName || '');
            if (card.age !== null && card.age !== undefined) set('op_age', card.age);
            set('op_nationality', card.nationality || 'ไทย');
            if (card.citizenId) set('op_idCardNo', card.citizenId);
            if (card.idCardIssuedBy) set('op_idCardIssuedBy', card.idCardIssuedBy);
            const ad = card.addressDetail || {};
            set('op_houseNo', ad.houseNo || '');
            set('op_moo', ad.moo || '');
            set('op_soi', ad.soi || '');
            set('op_road', ad.road || '');
            set('op_subDistrict', ad.subDistrict || '');
            set('op_district', ad.district || '');
            set('op_province', ad.province || '');
            toast('อ่านข้อมูลบัตรประชาชนเจ้าของโชว์รูมสำเร็จ กดบันทึกเพื่อจัดเก็บได้เลย', 'success');
          } catch (err) {
            toast(err.message || 'ไม่สามารถอ่านบัตรประชาชนได้', 'error');
          } finally {
            ownerReadBtn.disabled = false;
          }
        });
      }

      ownerForm?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const ageRaw = String(fd.get('op_age') || '').trim();
        const ownerParty = {
          prefix: String(fd.get('op_prefix') || '').trim(),
          fullName: String(fd.get('op_fullName') || '').trim(),
          age: ageRaw !== '' ? Number(ageRaw) : null,
          nationality: String(fd.get('op_nationality') || '').trim(),
          idCardNo: String(fd.get('op_idCardNo') || '').trim(),
          idCardIssuedBy: String(fd.get('op_idCardIssuedBy') || '').trim(),
          phone: String(fd.get('op_phone') || '').trim(),
          contractPlace: String(fd.get('op_contractPlace') || '').trim(),
          addressDetail: {
            houseNo: String(fd.get('op_houseNo') || '').trim(),
            moo: String(fd.get('op_moo') || '').trim(),
            soi: String(fd.get('op_soi') || '').trim(),
            road: String(fd.get('op_road') || '').trim(),
            subDistrict: String(fd.get('op_subDistrict') || '').trim(),
            district: String(fd.get('op_district') || '').trim(),
            province: String(fd.get('op_province') || '').trim(),
          },
        };
        try {
          const r = await api.put('/api/settings', { ownerParty });
          toast(r.message);
        } catch (err) {
          toast(err.message, 'error');
        }
      });
    }

    refreshIcons();
  }

  renderTabShell();
  await load();
}
