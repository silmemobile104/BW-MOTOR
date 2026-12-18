import { api } from '../api.js';
import { escapeHtml, statusBadge, openPrintWindow } from '../utils/format.js';
import { refreshIcons } from '../utils/ui.js';

/**
 * Global Command Search in the Top Bar (Ctrl+K or / shortcut).
 * Searches across vehicles, deals, customers, service jobs, products, and docs
 * via GET /api/workspace/global-search?q=... (RBAC-filtered on backend).
 */
export function mountGlobalSearch(containerEl, { navigate, openVehicle360 } = {}) {
  if (!containerEl) return;
  containerEl.innerHTML = `
    <div class="relative w-full max-w-md" data-global-search>
      <div class="relative flex items-center">
        <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3 pointer-events-none"></i>
        <input
          type="text"
          id="global-search-input"
          autocomplete="off"
          placeholder="ค้นหาทะเบียน, VIN, ลูกค้า, เบอร์โทร, เลขเอกสาร..."
          class="w-full pl-9 pr-16 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-blue-100 transition"
        />
        <button type="button" id="global-search-clear" class="hidden absolute right-12 p-0.5 text-slate-400 hover:text-slate-700" aria-label="ล้างคำค้น">&times;</button>
        <kbd class="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold text-slate-400 bg-white border border-slate-200 rounded absolute right-2.5 pointer-events-none">Ctrl K</kbd>
      </div>
      <div id="global-search-dropdown" class="hidden absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl z-50 max-h-[70vh] overflow-y-auto"></div>
    </div>
  `;
  refreshIcons();

  const wrap = containerEl.querySelector('[data-global-search]');
  const input = containerEl.querySelector('#global-search-input');
  const clearBtn = containerEl.querySelector('#global-search-clear');
  const dropdown = containerEl.querySelector('#global-search-dropdown');

  let timer = null;
  let composing = false;
  let activeIdx = -1;
  let flatItems = [];
  let reqSeq = 0;

  const closeDropdown = () => {
    dropdown.classList.add('hidden');
    activeIdx = -1;
  };

  const selectItem = (item) => {
    if (!item) return;
    closeDropdown();
    input.value = '';
    clearBtn.classList.add('hidden');
    if (item.vehicleId && item.type === 'vehicle' && typeof openVehicle360 === 'function') {
      openVehicle360(item.vehicleId);
      return;
    }
    if (item.type === 'accounting' && item.printType && item.route !== 'accounting') {
      openPrintWindow(item.printType, item.id);
      return;
    }
    if (item.route && typeof navigate === 'function') {
      navigate(item.route, item.routeParams || {});
    }
  };

  const renderResults = (data) => {
    flatItems = [];
    activeIdx = -1;
    const groups = data?.groups || [];
    if (!groups.length) {
      dropdown.innerHTML = `
        <div class="px-4 py-8 text-center">
          <div class="text-sm font-medium text-slate-600">ไม่พบข้อมูลที่ตรงกับ "${escapeHtml(data?.query || '')}"</div>
          <div class="text-xs text-slate-400 mt-1">ลองค้นหาด้วยเลขทะเบียน, เลขตัวถัง 4–6 ตัวท้าย, ชื่อลูกค้า หรือเลขเอกสาร</div>
        </div>
      `;
      dropdown.classList.remove('hidden');
      return;
    }

    let html = '<div class="py-1.5">';
    for (const g of groups) {
      html += `
        <div class="px-3 pt-2 pb-1 flex items-center gap-1.5 text-[11px] font-bold text-slate-400 uppercase tracking-wide">
          <i data-lucide="${escapeHtml(g.icon || 'file')}" class="w-3 h-3"></i>
          <span>${escapeHtml(g.label)}</span>
          <span class="ml-auto font-normal">${g.items.length}</span>
        </div>
      `;
      for (const item of g.items) {
        const idx = flatItems.length;
        flatItems.push(item);
        html += `
          <button type="button" data-gs-idx="${idx}"
            class="gs-item w-full text-left px-3 py-2 flex items-center justify-between gap-2 hover:bg-blue-50/70 transition">
            <div class="min-w-0">
              <div class="text-sm font-medium text-slate-800 truncate">${escapeHtml(item.title)}</div>
              ${item.subtitle ? `<div class="text-xs text-slate-500 truncate">${escapeHtml(item.subtitle)}</div>` : ''}
            </div>
            <div class="shrink-0 flex items-center gap-1.5">
              ${item.status ? statusBadge(item.status) : ''}
              <i data-lucide="arrow-up-right" class="w-3.5 h-3.5 text-slate-300"></i>
            </div>
          </button>
        `;
      }
    }
    html += `
      <div class="px-3 py-1.5 mt-1 border-t border-slate-100 text-[11px] text-slate-400 flex items-center justify-between">
        <span>ใช้ ↑ ↓ เพื่อเลือก • Enter เปิดทันที</span>
        <span>Esc เพื่อปิด</span>
      </div>
    </div>`;
    dropdown.innerHTML = html;
    dropdown.classList.remove('hidden');
    refreshIcons();

    dropdown.querySelectorAll('[data-gs-idx]').forEach((btn) => {
      btn.addEventListener('click', () => selectItem(flatItems[Number(btn.dataset.gsIdx)]));
    });
  };

  const highlightActive = () => {
    dropdown.querySelectorAll('[data-gs-idx]').forEach((el) => {
      const isAct = Number(el.dataset.gsIdx) === activeIdx;
      el.classList.toggle('bg-blue-50', isAct);
      if (isAct) el.scrollIntoView({ block: 'nearest' });
    });
  };

  const runSearch = async (q) => {
    clearBtn.classList.toggle('hidden', !q);
    if (!q) {
      closeDropdown();
      return;
    }
    const seq = ++reqSeq;
    dropdown.innerHTML = `<div class="px-4 py-5 space-y-2"><div class="skeleton h-4 w-48"></div><div class="skeleton h-8 w-full"></div><div class="skeleton h-8 w-5/6"></div></div>`;
    dropdown.classList.remove('hidden');
    try {
      const res = await api.get(`/api/workspace/global-search?q=${encodeURIComponent(q)}`);
      if (seq !== reqSeq) return;
      renderResults(res.data);
    } catch (err) {
      if (seq !== reqSeq) return;
      dropdown.innerHTML = `<div class="px-4 py-4 text-xs text-rose-600">${escapeHtml(err.message)}</div>`;
    }
  };

  const schedule = () => {
    clearTimeout(timer);
    const q = input.value.trim();
    clearBtn.classList.toggle('hidden', !q);
    if (!q) {
      closeDropdown();
      return;
    }
    timer = setTimeout(() => runSearch(q), 220);
  };

  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; schedule(); });
  input.addEventListener('input', () => { if (!composing) schedule(); });
  input.addEventListener('focus', () => {
    if (input.value.trim() && flatItems.length) dropdown.classList.remove('hidden');
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeDropdown();
      input.blur();
      return;
    }
    if (dropdown.classList.contains('hidden') || !flatItems.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      activeIdx = (activeIdx + 1) % flatItems.length;
      highlightActive();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      activeIdx = (activeIdx - 1 + flatItems.length) % flatItems.length;
      highlightActive();
    } else if (e.key === 'Enter' && activeIdx >= 0) {
      e.preventDefault();
      selectItem(flatItems[activeIdx]);
    }
  });

  clearBtn.addEventListener('click', () => {
    input.value = '';
    clearBtn.classList.add('hidden');
    closeDropdown();
    input.focus();
  });

  document.addEventListener('click', (e) => {
    if (!wrap.contains(e.target)) closeDropdown();
  });

  if (!window.__bwGlobalSearchKeyBound) {
    window.__bwGlobalSearchKeyBound = true;
    window.addEventListener('keydown', (e) => {
      const inp = document.getElementById('global-search-input');
      if (!inp || document.getElementById('app-shell')?.classList.contains('hidden')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inp.focus();
        inp.select();
        return;
      }
      if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName) && !document.activeElement?.isContentEditable) {
        e.preventDefault();
        inp.focus();
      }
    });
  }
}
