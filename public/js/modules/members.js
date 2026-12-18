import { api } from '../api.js';
import { escapeHtml, fmtInt } from '../utils/format.js';
import { renderPagination, bindLiveSearch, refreshIcons } from '../utils/ui.js';
import { renderEmptyState } from '../components/uiKit.js';
import {
  openCustomerFormModal,
  formatThaiBeDate,
  isCardExpired,
  REFERRAL_SOURCES,
} from '../utils/smartcard.js';

export async function renderMembers(container, { user, allowedMenus = [], routeParams = {} }) {
  const canEditMembers =
    ['MANAGEMENT', 'SALES', 'ACCOUNTING'].includes(user.role) ||
    allowedMenus.includes('members') ||
    allowedMenus.includes('sales') ||
    allowedMenus.includes('pos') ||
    allowedMenus.includes('service-jobs') ||
    allowedMenus.includes('accounting');

  const PAGE_LIMIT = 50;
  const state = { search: routeParams.search || '', customerType: '', referralSource: '', page: 1 };
  let rows = [];
  let reqSeq = 0;

  container.innerHTML = `
    <div class="space-y-4">
      <!-- KPI Summary (Clickable Quick Filter) -->
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button type="button" data-kpi-type="" class="card p-4 text-left hover:border-[#1D4ED8] transition">
          <div class="text-xs font-medium text-slate-500">สมาชิกทั้งหมด</div>
          <div id="mem-kpi-total" class="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">-</div>
        </button>
        <button type="button" data-kpi-type="INDIVIDUAL" class="card p-4 text-left hover:border-[#1D4ED8] transition">
          <div class="text-xs font-medium text-blue-700">บุคคลธรรมดา</div>
          <div id="mem-kpi-ind" class="font-display text-2xl font-bold text-[#1D4ED8] mt-1 tabular-nums">-</div>
        </button>
        <button type="button" data-kpi-type="COMPANY" class="card p-4 text-left hover:border-[#1D4ED8] transition">
          <div class="text-xs font-medium text-emerald-700">นิติบุคคล / บริษัท</div>
          <div id="mem-kpi-comp" class="font-display text-2xl font-bold text-emerald-700 mt-1 tabular-nums">-</div>
        </button>
      </div>

      <!-- Filter Bar (Instant Real-Time, No Search Button) -->
      <div class="card p-4 flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <input id="mem-search" type="search" value="${escapeHtml(state.search)}" placeholder="ค้นหาชื่อสมาชิก (ไทย/อังกฤษ), เบอร์โทร, เลขบัตรประชาชน / ผู้เสียภาษี..." class="input-field w-80 max-w-full" />
          <select id="mem-type" class="input-field w-40">
            <option value="">ทุกประเภท</option>
            <option value="INDIVIDUAL">บุคคลธรรมดา</option>
            <option value="COMPANY">นิติบุคคล</option>
          </select>
          <select id="mem-source" class="input-field w-44">
            <option value="">รู้จักจาก: ทั้งหมด</option>
            ${REFERRAL_SOURCES.map((src) => `<option value="${escapeHtml(src)}">${escapeHtml(src)}</option>`).join('')}
          </select>
          <button type="button" id="mem-reset" class="btn-ghost btn-sm text-xs ${state.search ? '' : 'hidden'}">ล้างตัวกรอง</button>
        </div>
        <div class="flex flex-wrap items-center gap-3">
          <span class="text-xs font-semibold text-slate-500">แสดง <span id="mem-filtered-count" class="text-slate-900 tabular-nums">0</span> ราย</span>
          ${
            canEditMembers
              ? `<button type="button" id="btn-add-member" class="btn-primary"><i data-lucide="credit-card" class="w-4 h-4"></i> เพิ่มสมาชิก / อ่านบัตร</button>`
              : ''
          }
        </div>
      </div>

      <!-- Table -->
      <div id="mem-results" class="card overflow-hidden"></div>
    </div>
  `;

  function openMemberModal(member = null) {
    openCustomerFormModal({
      customer: member,
      onSaved: () => load(),
    });
  }

  function syncKpiHighlight() {
    container.querySelectorAll('[data-kpi-type]').forEach((btn) => {
      const active = btn.dataset.kpiType === state.customerType;
      btn.classList.toggle('ring-2', active);
      btn.classList.toggle('ring-[#1D4ED8]', active);
    });
  }

  async function load() {
    const seq = ++reqSeq;
    syncKpiHighlight();

    const res = await api.get('/api/customers', {
      search: state.search,
      customerType: state.customerType,
      referralSource: state.referralSource,
      page: state.page,
      limit: PAGE_LIMIT,
    });
    if (seq !== reqSeq) return;

    rows = res.data || [];
    const total = res.total ?? rows.length;
    const summary = res.summary || { total, individual: 0, company: 0 };

    container.querySelector('#mem-kpi-total').textContent = fmtInt(summary.total);
    container.querySelector('#mem-kpi-ind').textContent = fmtInt(summary.individual);
    container.querySelector('#mem-kpi-comp').textContent = fmtInt(summary.company);
    container.querySelector('#mem-filtered-count').textContent = fmtInt(total);

    const resultsBox = container.querySelector('#mem-results');
    resultsBox.innerHTML = `
      <div class="overflow-x-auto">
        <table class="data-table">
          <thead>
            <tr>
              <th>ชื่อ-นามสกุล / นิติบุคคล</th>
              <th>ประเภท</th>
              <th>รู้จักจาก</th>
              <th>เบอร์โทร / เลขบัตร</th>
              <th>ที่อยู่</th>
              ${canEditMembers ? '<th class="text-right">จัดการ</th>' : ''}
            </tr>
          </thead>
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
                      return `
                        <tr>
                          <td>
                            <div class="font-semibold text-slate-900">${escapeHtml(c.fullName)}</div>
                            ${
                              metaParts.length
                                ? `<div class="text-[11px] text-slate-500">${escapeHtml(metaParts.join(' • '))}</div>`
                                : ''
                            }
                            ${
                              expired
                                ? `<span class="inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">บัตรหมดอายุ ${escapeHtml(formatThaiBeDate(c.cardExpiryDate))}</span>`
                                : ''
                            }
                          </td>
                          <td class="text-xs whitespace-nowrap">
                            <span class="px-2 py-0.5 rounded-full font-semibold border ${
                              c.customerType === 'COMPANY'
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-blue-50 text-[#1D4ED8] border-blue-200'
                            }">${c.customerType === 'COMPANY' ? 'นิติบุคคล' : 'บุคคลธรรมดา'}</span>
                          </td>
                          <td class="text-xs whitespace-nowrap">
                            ${
                              c.referralSource
                                ? `<span class="px-2 py-0.5 rounded-full font-semibold bg-amber-50 text-amber-800 border border-amber-200">${escapeHtml(c.referralSource)}</span>${
                                    c.referralNote
                                      ? `<div class="text-[11px] text-slate-500 mt-0.5 max-w-[160px] truncate" title="${escapeHtml(c.referralNote)}">${escapeHtml(c.referralNote)}</div>`
                                      : ''
                                  }`
                                : '<span class="text-slate-400">-</span>'
                            }
                          </td>
                          <td class="text-xs tabular-nums whitespace-nowrap">
                            <div class="font-semibold text-slate-800">${escapeHtml(c.phone || '-')}</div>
                            <div class="text-slate-400">${escapeHtml(c.idCardOrTaxId || '-')}</div>
                          </td>
                          <td class="text-xs text-slate-600">${escapeHtml(c.address || '-')}</td>
                          ${
                            canEditMembers
                              ? `<td class="text-right whitespace-nowrap"><button type="button" data-edit-member="${c._id}" class="btn-secondary btn-sm">แก้ไข</button></td>`
                              : ''
                          }
                        </tr>
                      `;
                    })
                    .join('')
                : `<tr><td colspan="${canEditMembers ? 6 : 5}" class="p-0">${renderEmptyState({ icon: 'contact', title: 'ไม่พบข้อมูลสมาชิก', subtitle: 'ลองปรับคำค้นหา หรือกดเพิ่มสมาชิกใหม่ด้วยเครื่องอ่านบัตรประชาชน', compact: true })}</td></tr>`
            }
          </tbody>
        </table>
      </div>
      ${renderPagination({ page: state.page, limit: PAGE_LIMIT, total })}
    `;

    resultsBox.querySelectorAll('[data-edit-member]').forEach((btn) => {
      btn.onclick = () => {
        const member = rows.find((x) => x._id === btn.dataset.editMember);
        if (member) openMemberModal(member);
      };
    });
    resultsBox.querySelectorAll('[data-page]').forEach((btn) => {
      btn.onclick = () => {
        state.page = Number(btn.dataset.page);
        load();
      };
    });

    refreshIcons();
  }

  bindLiveSearch(container.querySelector('#mem-search'), (val) => {
    state.search = val;
    state.page = 1;
    container.querySelector('#mem-reset')?.classList.toggle('hidden', !(state.search || state.customerType || state.referralSource));
    load();
  });
  container.querySelector('#mem-type').addEventListener('change', (e) => {
    state.customerType = e.target.value;
    state.page = 1;
    container.querySelector('#mem-reset')?.classList.toggle('hidden', !(state.search || state.customerType || state.referralSource));
    load();
  });
  container.querySelector('#mem-source').addEventListener('change', (e) => {
    state.referralSource = e.target.value;
    state.page = 1;
    container.querySelector('#mem-reset')?.classList.toggle('hidden', !(state.search || state.customerType || state.referralSource));
    load();
  });
  container.querySelector('#mem-reset')?.addEventListener('click', () => {
    state.search = '';
    state.customerType = '';
    state.referralSource = '';
    state.page = 1;
    container.querySelector('#mem-search').value = '';
    container.querySelector('#mem-type').value = '';
    container.querySelector('#mem-source').value = '';
    container.querySelector('#mem-reset').classList.add('hidden');
    load();
  });
  container.querySelectorAll('[data-kpi-type]').forEach((btn) => {
    btn.onclick = () => {
      state.customerType = btn.dataset.kpiType;
      state.page = 1;
      const sel = container.querySelector('#mem-type');
      if (sel) sel.value = state.customerType;
      load();
    };
  });
  container.querySelector('#btn-add-member')?.addEventListener('click', () => openMemberModal(null));

  refreshIcons();
  await load();
}
