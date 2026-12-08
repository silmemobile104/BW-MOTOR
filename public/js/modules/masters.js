import { api } from '../api.js';
import {
  escapeHtml,
  fmtMoney,
  ROLE_LABELS,
  SUPPLIER_CATEGORY_LABELS,
  statusBadge,
} from '../utils/format.js';
import { toast, openModal, bindLiveSearch, refreshIcons } from '../utils/ui.js';
import {
  openCustomerFormModal,
  formatThaiBeDate,
  isCardExpired,
} from '../utils/smartcard.js';

export async function renderMasters(container, { user, allowedMenus = [] }) {
  const isMgmt = user.role === 'MANAGEMENT';
  const canViewSuppliers = ['MANAGEMENT', 'PURCHASING', 'INVENTORY', 'ACCOUNTING'].includes(user.role) || allowedMenus.includes('masters') || allowedMenus.includes('purchasing');
  const canEditModels = ['MANAGEMENT', 'PURCHASING'].includes(user.role) || allowedMenus.includes('masters');
  const canEditFinances = ['MANAGEMENT', 'ACCOUNTING'].includes(user.role) || allowedMenus.includes('accounting');
  const canEditCustomers = ['MANAGEMENT', 'SALES', 'ACCOUNTING', 'INSPECTION'].includes(user.role) || allowedMenus.includes('masters');
  const canEditSuppliers = ['MANAGEMENT', 'PURCHASING', 'ACCOUNTING'].includes(user.role) || allowedMenus.includes('masters');
  let tab = user.role === 'SALES' ? 'customers' : user.role === 'PURCHASING' ? 'suppliers' : 'models';
  const modelFilter = { brand: '', search: '' };
  const supplierFilter = { category: '', search: '' };
  let customerSearch = '';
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

  function openCustomerModal(c = null) {
    openCustomerFormModal({
      customer: c,
      onSaved: () => load(),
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
    const firstNew = (f?.rateTables || []).find((r) => r.condition === 'NEW');
    const firstUsed = (f?.rateTables || []).find((r) => r.condition === 'USED');
    openModal({
      title: isEdit ? `แก้ไขข้อมูลไฟแนนซ์ — ${f.name}` : 'เพิ่มบริษัทไฟแนนซ์ภายนอก',
      size: 'md',
      bodyHtml: `
        <form id="f-form" class="space-y-3 text-sm">
          <div><label class="form-label">ชื่อบริษัทไฟแนนซ์ *</label><input name="name" required value="${escapeHtml(f?.name || '')}" class="input-field" /></div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="form-label">ข้อมูลติดต่อ</label><input name="contactInfo" value="${escapeHtml(f?.contactInfo || '')}" class="input-field" /></div>
            <div><label class="form-label">เลขผู้เสียภาษี</label><input name="taxId" value="${escapeHtml(f?.taxId || '')}" class="input-field tabular-nums" /></div>
          </div>
          <div><label class="form-label">ที่อยู่</label><input name="address" value="${escapeHtml(f?.address || '')}" class="input-field" /></div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="form-label">ดอกเบี้ยมาตรฐาน มือ 1 (%/ด.)</label><input type="number" step="0.01" name="rateNew" value="${firstNew?.flatRateMonthly ?? 1.19}" class="input-field tabular-nums" /></div>
            <div><label class="form-label">ดอกเบี้ยมาตรฐาน มือ 2 (%/ด.)</label><input type="number" step="0.01" name="rateUsed" value="${firstUsed?.flatRateMonthly ?? 1.55}" class="input-field tabular-nums" /></div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="form-label">ค่าธรรมเนียมสัญญา มือ 1 (บาท)</label><input type="number" name="feeNew" value="${firstNew?.fee ?? 1200}" class="input-field tabular-nums" /></div>
            <div><label class="form-label">ค่าธรรมเนียมสัญญา มือ 2 (บาท)</label><input type="number" name="feeUsed" value="${firstUsed?.fee ?? 1500}" class="input-field tabular-nums" /></div>
          </div>
          ${
            isEdit
              ? `<label class="flex items-center gap-2 text-xs text-slate-600 pt-1"><input type="checkbox" name="overwriteRates" /> อัปเดตตารางดอกเบี้ยทุกงวดด้วยอัตราด้านบน (หากไม่ติ๊กจะคงตารางดอกเบี้ยเดิมไว้)</label>`
              : ''
          }
        </form>
      `,
      footerHtml: `<button type="button" data-close-modal class="btn-secondary">ยกเลิก</button><button type="submit" form="f-form" class="btn-primary">บันทึก</button>`,
      onMount(ov, close) {
        ov.querySelector('#f-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const rN = Number(fd.get('rateNew') || 1.19);
          const rU = Number(fd.get('rateUsed') || 1.55);
          const fN = Number(fd.get('feeNew') || 1200);
          const fU = Number(fd.get('feeUsed') || 1500);
          const shouldUpdateRates = !isEdit || fd.get('overwriteRates') === 'on';
          const rateTables = shouldUpdateRates
            ? [
                ...[12, 24, 36, 48].map((t) => ({ condition: 'NEW', termMonths: t, flatRateMonthly: rN, fee: fN })),
                ...[12, 24, 36].map((t) => ({ condition: 'USED', termMonths: t, flatRateMonthly: rU, fee: fU })),
              ]
            : f.rateTables;
          try {
            const payload = {
              name: fd.get('name'),
              contactInfo: fd.get('contactInfo'),
              taxId: fd.get('taxId'),
              address: fd.get('address'),
              rateTables,
            };
            const r = isEdit
              ? await api.put(`/api/finance-companies/${f._id}`, payload)
              : await api.post('/api/finance-companies', payload);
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

  function openAddUserModal() {
    openModal({
      title: 'เพิ่มบัญชีพนักงานใหม่',
      size: 'sm',
      bodyHtml: `
        <form id="u-form" class="space-y-3 text-sm">
          <div><label class="form-label">Username *</label><input name="username" required class="input-field" /></div>
          <div><label class="form-label">ชื่อ-นามสกุล *</label><input name="fullName" required class="input-field" /></div>
          <div>
            <label class="form-label">ฝ่าย / สิทธิ์การใช้งาน *</label>
            <select name="role" class="input-field">
              ${Object.entries(ROLE_LABELS).map(([k, v]) => `<option value="${k}">${v} (${k})</option>`).join('')}
            </select>
          </div>
          <div><label class="form-label">รหัสผ่านเริ่มต้น (อย่างน้อย 6 ตัว) *</label><input type="password" name="password" required minlength="6" value="123456" class="input-field" /></div>
        </form>
      `,
      footerHtml: `<button type="button" data-close-modal class="btn-secondary">ยกเลิก</button><button type="submit" form="u-form" class="btn-primary">สร้างบัญชี</button>`,
      onMount(ov, close) {
        ov.querySelector('#u-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const r = await api.post('/api/users', Object.fromEntries(new FormData(e.target)));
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
    } else if (tab === 'customers') {
      tabContentShell = `
        <div class="card overflow-hidden">
          <div class="px-5 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-display text-sm font-semibold">ฐานข้อมูลลูกค้า (<span id="masters-count">0</span> ราย)</h3>
            <div class="flex flex-wrap items-center gap-2">
              <input id="c-search-input" type="search" value="${escapeHtml(customerSearch)}" placeholder="ค้นหาชื่อลูกค้า, เบอร์โทร, เลขบัตร..." class="input-field w-64 py-1.5 text-xs" />
              ${canEditCustomers ? `<button id="btn-add-cust" class="btn-primary btn-sm"><i data-lucide="credit-card" class="w-3.5 h-3.5"></i> เพิ่มลูกค้า / อ่านบัตร</button>` : ''}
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
    }

    container.innerHTML = `
      <div class="space-y-4">
        <div class="inline-flex flex-wrap rounded-xl bg-white border border-slate-200 p-1 gap-1">
          <button type="button" data-mtab="models" class="px-3.5 py-2 rounded-lg text-sm font-semibold ${tab === 'models' ? 'bg-[#1D4ED8] text-white' : 'text-slate-600 hover:bg-slate-100'}">รุ่นรถ</button>
          <button type="button" data-mtab="finances" class="px-3.5 py-2 rounded-lg text-sm font-semibold ${tab === 'finances' ? 'bg-[#1D4ED8] text-white' : 'text-slate-600 hover:bg-slate-100'}">ไฟแนนซ์ภายนอก</button>
          <button type="button" data-mtab="customers" class="px-3.5 py-2 rounded-lg text-sm font-semibold ${tab === 'customers' ? 'bg-[#1D4ED8] text-white' : 'text-slate-600 hover:bg-slate-100'}">ลูกค้า</button>
          ${canViewSuppliers ? `<button type="button" data-mtab="suppliers" class="px-3.5 py-2 rounded-lg text-sm font-semibold ${tab === 'suppliers' ? 'bg-[#1D4ED8] text-white' : 'text-slate-600 hover:bg-slate-100'}">คู่ค้า / ดีลเลอร์</button>` : ''}
          ${isMgmt ? `<button type="button" data-mtab="users" class="px-3.5 py-2 rounded-lg text-sm font-semibold ${tab === 'users' ? 'bg-[#1D4ED8] text-white' : 'text-slate-600 hover:bg-slate-100'}">พนักงาน 6 ฝ่าย</button>` : ''}
          <button type="button" data-mtab="settings" class="px-3.5 py-2 rounded-lg text-sm font-semibold ${tab === 'settings' ? 'bg-[#1D4ED8] text-white' : 'text-slate-600 hover:bg-slate-100'}">ตั้งค่าร้าน &amp; Drive</button>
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
    } else if (tab === 'customers') {
      bindLiveSearch(container.querySelector('#c-search-input'), (val) => {
        customerSearch = val;
        load();
      });
      container.querySelector('#btn-add-cust')?.addEventListener('click', () => openCustomerModal(null));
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
            .map(
              (f) => `
            <div class="card p-4 space-y-2">
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div class="font-display font-semibold text-slate-900">${escapeHtml(f.name)}</div>
                  <div class="text-xs text-slate-500">${escapeHtml(f.contactInfo)} • เลขผู้เสียภาษี: ${escapeHtml(f.taxId || '-')}</div>
                  ${f.address ? `<div class="text-xs text-slate-400 mt-0.5">${escapeHtml(f.address)}</div>` : ''}
                </div>
                ${canEditFinances ? `<button type="button" data-edit-fin="${f._id}" class="btn-secondary btn-sm">แก้ไข</button>` : ''}
              </div>
              <div class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-8 gap-2 text-xs tabular-nums pt-2">
                ${(f.rateTables || [])
                  .map(
                    (rt) => `
                  <div class="p-2 rounded bg-slate-50 border border-slate-200">
                    <div class="font-semibold ${rt.condition === 'NEW' ? 'text-blue-700' : 'text-amber-700'}">${rt.condition === 'NEW' ? 'มือ 1' : 'มือ 2'} • ${rt.termMonths} งวด</div>
                    <div class="text-slate-900 font-bold">${rt.flatRateMonthly}% / ด.</div>
                    <div class="text-[10px] text-slate-400">ค่าธรรมเนียม ฿${rt.fee}</div>
                  </div>
                `
                  )
                  .join('')}
              </div>
            </div>
          `
            )
            .join('')}
        </div>
      `;
      dataBox.querySelector('#btn-add-fin')?.addEventListener('click', () => openFinanceModal(null));
      dataBox.querySelectorAll('[data-edit-fin]').forEach((b) => {
        b.onclick = () => openFinanceModal(currentRows.find((x) => x._id === b.dataset.editFin));
      });
    } else if (tab === 'customers') {
      const res = await api.get('/api/customers', { search: customerSearch, limit: 100 });
      if (seq !== reqSeq || tab !== 'customers') return;
      const rows = res.data || [];
      currentRows = rows;
      if (countEl) countEl.textContent = res.total ?? rows.length;
      dataBox.innerHTML = `
        <table class="data-table">
          <thead><tr><th>ชื่อ-นามสกุล / นิติบุคคล</th><th>ประเภท</th><th>เลขบัตร / ผู้เสียภาษี</th><th>เบอร์โทร</th><th>ที่อยู่</th>${canEditCustomers ? '<th class="text-right">จัดการ</th>' : ''}</tr></thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map((c) => {
                      const metaParts = [
                        c.fullNameEn || '',
                        c.gender || '',
                        c.birthdate ? `เกิด ${formatThaiBeDate(c.birthdate)}` : '',
                      ].filter(Boolean);
                      const expired = c.cardExpiryDate && isCardExpired(c.cardExpiryDate);
                      return `<tr>
                        <td>
                          <div class="font-semibold text-slate-900">${escapeHtml(c.fullName)}</div>
                          ${metaParts.length ? `<div class="text-[11px] text-slate-500">${escapeHtml(metaParts.join(' • '))}</div>` : ''}
                          ${expired ? `<span class="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">บัตรหมดอายุ ${escapeHtml(formatThaiBeDate(c.cardExpiryDate))}</span>` : ''}
                        </td>
                        <td class="text-xs whitespace-nowrap">${c.customerType === 'COMPANY' ? 'นิติบุคคล' : 'บุคคลธรรมดา'}</td>
                        <td class="text-xs tabular-nums whitespace-nowrap">${escapeHtml(c.idCardOrTaxId)}</td>
                        <td class="text-xs tabular-nums whitespace-nowrap">${escapeHtml(c.phone)}</td>
                        <td class="text-xs text-slate-600">${escapeHtml(c.address || '-')}</td>
                        ${canEditCustomers ? `<td class="text-right whitespace-nowrap"><button type="button" data-edit-cust="${c._id}" class="btn-secondary btn-sm">แก้ไข</button></td>` : ''}
                      </tr>`;
                    })
                    .join('')
                : `<tr><td colspan="${canEditCustomers ? 6 : 5}" class="text-center py-8 text-slate-400">ยังไม่มีข้อมูลลูกค้าในระบบ (กด "เพิ่มลูกค้า / อ่านบัตร" เพื่อเพิ่มลูกค้าด้วยเครื่องอ่านบัตรประชาชน)</td></tr>`
            }
          </tbody>
        </table>
      `;
      dataBox.querySelectorAll('[data-edit-cust]').forEach((b) => {
        b.onclick = () => openCustomerModal(currentRows.find((x) => x._id === b.dataset.editCust));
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
    } else if (tab === 'users' && isMgmt) {
      const res = await api.get('/api/users');
      if (seq !== reqSeq || tab !== 'users') return;
      const rows = res.data || [];
      dataBox.innerHTML = `
        <div class="card overflow-hidden">
          <div class="px-5 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h3 class="font-display text-sm font-semibold">จัดการบัญชีพนักงานและสิทธิ์ 6 ฝ่าย (RBAC)</h3>
            <button id="btn-add-user" class="btn-primary btn-sm">+ เพิ่มพนักงาน</button>
          </div>
          <table class="data-table">
            <thead><tr><th>Username</th><th>ชื่อ-นามสกุล</th><th>สิทธิ์ฝ่าย (Role)</th><th>สถานะ</th><th class="text-right">จัดการ</th></tr></thead>
            <tbody>
              ${rows
                .map(
                  (u) => `
                <tr>
                  <td class="font-semibold tabular-nums">${escapeHtml(u.username)}</td>
                  <td>${escapeHtml(u.fullName)}</td>
                  <td><span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-[#1D4ED8] border border-blue-200">${escapeHtml(ROLE_LABELS[u.role] || u.role)}</span></td>
                  <td>${u.isActive ? statusBadge('APPROVED', 'ใช้งานอยู่') : statusBadge('REJECTED', 'ระงับใช้งาน')}</td>
                  <td class="text-right">
                    <button type="button" data-toggle-user="${u._id}" data-active="${u.isActive}" class="btn-secondary btn-sm">${u.isActive ? 'ระงับบัญชี' : 'เปิดใช้งาน'}</button>
                  </td>
                </tr>
              `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;
      dataBox.querySelector('#btn-add-user')?.addEventListener('click', openAddUserModal);
      dataBox.querySelectorAll('[data-toggle-user]').forEach((b) => {
        b.onclick = async () => {
          const active = b.dataset.active === 'true';
          try {
            const r = await api.put(`/api/users/${b.dataset.toggleUser}`, { isActive: !active });
            toast(r.message);
            load();
          } catch (err) {
            toast(err.message, 'error');
          }
        };
      });
    } else if (tab === 'settings') {
      const res = await api.get('/api/settings');
      if (seq !== reqSeq || tab !== 'settings') return;
      const { shopProfile: sp, driveStatus: ds } = res.data;
      dataBox.innerHTML = `
        <div class="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form id="shop-settings-form" class="card p-5 space-y-3 text-sm">
            <h3 class="font-display font-semibold text-slate-900">ข้อมูลหัวเอกสาร A4 โชว์รูม BW MOTOR</h3>
            <div><label class="form-label">ชื่อบริษัท / โชว์รูม</label><input name="shopName" value="${escapeHtml(sp.shopName)}" ${!isMgmt ? 'disabled' : ''} class="input-field" /></div>
            <div class="grid grid-cols-2 gap-3">
              <div><label class="form-label">สาขา</label><input name="branchName" value="${escapeHtml(sp.branchName || '')}" ${!isMgmt ? 'disabled' : ''} class="input-field" /></div>
              <div><label class="form-label">เลขประจำตัวผู้เสียภาษี</label><input name="taxId" value="${escapeHtml(sp.taxId || '')}" ${!isMgmt ? 'disabled' : ''} class="input-field tabular-nums" /></div>
            </div>
            <div><label class="form-label">เบอร์โทรศัพท์</label><input name="phone" value="${escapeHtml(sp.phone || '')}" ${!isMgmt ? 'disabled' : ''} class="input-field" /></div>
            <div><label class="form-label">ที่อยู่โชว์รูม</label><textarea name="address" rows="2" ${!isMgmt ? 'disabled' : ''} class="input-field">${escapeHtml(sp.address || '')}</textarea></div>
            <div class="grid grid-cols-2 gap-3">
              <div><label class="form-label">เกณฑ์แจ้งเตือนรถค้างสต็อก (วัน)</label><input type="number" name="agingThresholdDays" value="${sp.agingThresholdDays || 45}" ${!isMgmt ? 'disabled' : ''} class="input-field tabular-nums" /></div>
              <div><label class="form-label">วันหมดอายุใบจองเริ่มต้น (วัน)</label><input type="number" name="reservationDefaultDays" value="${sp.reservationDefaultDays || 7}" ${!isMgmt ? 'disabled' : ''} class="input-field tabular-nums" /></div>
            </div>
            ${isMgmt ? `<div class="text-right pt-2"><button type="submit" class="btn-primary">บันทึกการตั้งค่า</button></div>` : ''}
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
    }

    refreshIcons();
  }

  renderTabShell();
  await load();
}
