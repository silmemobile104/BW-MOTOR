import { api } from '../api.js';
import { escapeHtml, fmtInt, fmtMoney, DOC_TYPE_LABELS, openPrintWindow, THAI_PROVINCES } from './format.js';

export function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

export function toast(message, type = 'success') {
  const root = document.getElementById('toast-root');
  if (!root) return;

  const styles = {
    success: 'bg-emerald-700 text-white border-emerald-800',
    error: 'bg-rose-700 text-white border-rose-800',
    warning: 'bg-amber-600 text-white border-amber-700',
    info: 'bg-slate-800 text-white border-slate-900',
  };
  const icons = {
    success: 'check-circle-2',
    error: 'alert-circle',
    warning: 'alert-triangle',
    info: 'info',
  };

  const el = document.createElement('div');
  el.className = `pointer-events-auto flex items-start gap-2.5 px-4 py-3 rounded-xl border shadow-lg text-sm transition-all duration-200 ${
    styles[type] || styles.info
  }`;
  el.innerHTML = `
    <i data-lucide="${icons[type] || 'info'}" class="w-4 h-4 shrink-0 mt-0.5"></i>
    <div class="flex-1 whitespace-pre-line leading-snug">${escapeHtml(message)}</div>
    <button type="button" class="opacity-75 hover:opacity-100 ml-2">&times;</button>
  `;
  el.querySelector('button').onclick = () => el.remove();
  root.appendChild(el);
  refreshIcons();

  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 220);
  }, type === 'error' ? 6000 : 3500);
}

export function openModal({
  title,
  subtitle = '',
  bodyHtml,
  footerHtml = '',
  size = 'lg',
  dirtyGuard = true,
  onMount = null,
}) {
  const root = document.getElementById('modal-root');
  const maxWidth =
    {
      sm: 'max-w-md',
      md: 'max-w-xl',
      lg: 'max-w-3xl',
      xl: 'max-w-5xl',
      full: 'max-w-6xl',
    }[size] || 'max-w-3xl';

  const overlay = document.createElement('div');
  overlay.className =
    'fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto';
  overlay.innerHTML = `
    <div class="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full ${maxWidth} max-h-[92vh] flex flex-col overflow-hidden my-auto">
      <div class="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 bg-slate-50/70 shrink-0">
        <div class="min-w-0">
          <h3 class="font-display text-base font-semibold text-slate-900 truncate">${escapeHtml(title)}</h3>
          ${subtitle ? `<p class="text-xs text-slate-500 mt-0.5 truncate">${escapeHtml(subtitle)}</p>` : ''}
        </div>
        <button type="button" data-close-modal aria-label="ปิดหน้าต่าง" class="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition shrink-0">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>
      </div>
      <div class="p-6 overflow-y-auto flex-1">${bodyHtml}</div>
      ${
        footerHtml
          ? `<div class="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0">${footerHtml}</div>`
          : ''
      }
    </div>
  `;

  let isDirty = false;
  let guardPromptOpen = false;
  const markDirty = (e) => {
    if (!dirtyGuard || !e.isTrusted) return;
    const el = e.target;
    if (!el || !el.closest) return;
    if (el.hasAttribute('data-ignore-dirty')) return;
    if (el.closest('form, [data-track-dirty]')) {
      isDirty = true;
    }
  };
  overlay.addEventListener('input', markDirty);
  overlay.addEventListener('change', markDirty);

  // Programmatic close always closes cleanly (e.g., right after save).
  const close = () => {
    isDirty = false;
    overlay.remove();
  };

  // Explicit user close via × / Cancel buttons checks dirty form state.
  // Never close on outside backdrop click per standing UX requirement.
  const requestClose = async () => {
    if (!dirtyGuard || !isDirty || guardPromptOpen) {
      close();
      return;
    }
    guardPromptOpen = true;
    try {
      const ok = await confirmDialog({
        title: 'ยังไม่ได้บันทึกข้อมูล',
        message: 'คุณมีการแก้ไขข้อมูลค้างอยู่ในหน้าต่างนี้ ต้องการปิดโดยไม่บันทึกหรือไม่?',
        confirmText: 'ปิดโดยไม่บันทึก',
        tone: 'rose',
      });
      if (ok) close();
    } finally {
      guardPromptOpen = false;
    }
  };

  overlay.querySelectorAll('[data-close-modal]').forEach((btn) => (btn.onclick = requestClose));

  root.appendChild(overlay);
  refreshIcons();

  if (typeof onMount === 'function') {
    onMount(overlay, close);
  }
  return { overlay, close, markClean: () => { isDirty = false; } };
}

export function confirmDialog({ title, message, confirmText = 'ยืนยัน', tone = 'primary' }) {
  return new Promise((resolve) => {
    const btnClass =
      tone === 'rose' ? 'btn-rose' : tone === 'emerald' ? 'btn-emerald' : 'btn-primary';
    const { overlay, close } = openModal({
      title,
      size: 'sm',
      dirtyGuard: false,
      bodyHtml: `<p class="text-sm text-slate-700 whitespace-pre-line leading-relaxed">${escapeHtml(
        message
      )}</p>`,
      footerHtml: `
        <button type="button" data-cancel class="btn-secondary">ยกเลิก</button>
        <button type="button" data-confirm class="${btnClass}">${escapeHtml(confirmText)}</button>
      `,
    });
    const cancel = () => {
      close();
      resolve(false);
    };
    overlay.querySelector('[data-cancel]').onclick = cancel;
    overlay.querySelectorAll('[data-close-modal]').forEach((btn) => (btn.onclick = cancel));
    overlay.querySelector('[data-confirm]').onclick = () => {
      close();
      resolve(true);
    };
  });
}

export function renderPhotoGallery(photos = [], emptyText = 'ยังไม่มีรูปภาพแนบ') {
  if (!photos || !photos.length) {
    return `<div class="text-xs text-slate-400 italic py-2">${escapeHtml(emptyText)}</div>`;
  }
  return `
    <div class="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
      ${photos
        .map(
          (p) => `
        <a href="/api/files/${escapeHtml(p.fileId)}" target="_blank" rel="noopener"
           class="group block rounded-lg overflow-hidden border border-slate-200 bg-slate-50 hover:border-blue-400 transition">
          <div class="aspect-video bg-slate-100 overflow-hidden flex items-center justify-center">
            <img src="/api/files/${escapeHtml(p.fileId)}" alt="${escapeHtml(p.caption || 'photo')}"
                 class="w-full h-full object-cover group-hover:scale-105 transition"
                 onerror="this.parentElement.innerHTML='<span class=\\'text-xs text-slate-400 p-2\\'>ดูไฟล์แนบ</span>'" />
          </div>
          ${
            p.caption
              ? `<div class="px-2 py-1 text-[11px] text-slate-600 truncate">${escapeHtml(
                  p.caption
                )}</div>`
              : ''
          }
        </a>
      `
        )
        .join('')}
    </div>
  `;
}

export function renderPagination({ page, limit, total, onPage }) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  if (totalPages <= 1) return '';
  return `
    <div class="flex items-center justify-between px-4 py-3 border-t border-slate-200 text-xs text-slate-600 bg-slate-50/50">
      <div>แสดงหน้า <span class="font-semibold">${page}</span> จาก <span class="font-semibold">${totalPages}</span> (ทั้งหมด ${total} รายการ)</div>
      <div class="flex gap-1.5">
        <button type="button" data-page="${page - 1}" ${
    page <= 1 ? 'disabled' : ''
  } class="btn-secondary btn-sm">ก่อนหน้า</button>
        <button type="button" data-page="${page + 1}" ${
    page >= totalPages ? 'disabled' : ''
  } class="btn-secondary btn-sm">ถัดไป</button>
      </div>
    </div>
  `;
}

export function openLightbox(photos = [], startIndex = 0) {
  if (!Array.isArray(photos) || !photos.length) return;
  let idx = Math.max(0, Math.min(startIndex, photos.length - 1));
  const root = document.getElementById('lightbox-root') || document.body;

  const overlay = document.createElement('div');
  overlay.className = 'fixed inset-0 z-[80] bg-slate-950/90 flex flex-col';

  const render = () => {
    const item = photos[idx];
    const url = `/api/files/${encodeURIComponent(item.fileId)}`;
    overlay.innerHTML = `
      <div class="flex items-center justify-between px-5 py-3 text-white border-b border-white/10 shrink-0">
        <div class="min-w-0">
          <div class="text-sm font-semibold truncate">${escapeHtml(item.caption || 'ไฟล์แนบ')}</div>
          <div class="text-xs text-slate-300">${idx + 1} / ${photos.length}${item.group ? ` • ${escapeHtml(item.group)}` : ''}</div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <a href="${url}" target="_blank" rel="noopener" class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white inline-flex items-center gap-1.5">
            <i data-lucide="external-link" class="w-3.5 h-3.5"></i>เปิดแท็บใหม่
          </a>
          <button type="button" data-lb-close class="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white" aria-label="ปิด">
            <i data-lucide="x" class="w-5 h-5"></i>
          </button>
        </div>
      </div>
      <div class="flex-1 flex items-center justify-center relative p-6 overflow-hidden">
        ${photos.length > 1 ? `
          <button type="button" data-lb-prev class="absolute left-4 p-2.5 rounded-full bg-white/15 hover:bg-white/30 text-white">
            <i data-lucide="chevron-left" class="w-6 h-6"></i>
          </button>` : ''}
        <img data-lb-img src="${url}" alt="${escapeHtml(item.caption || 'photo')}"
          class="max-h-full max-w-full object-contain rounded-lg shadow-2xl" />
        ${photos.length > 1 ? `
          <button type="button" data-lb-next class="absolute right-4 p-2.5 rounded-full bg-white/15 hover:bg-white/30 text-white">
            <i data-lucide="chevron-right" class="w-6 h-6"></i>
          </button>` : ''}
      </div>
    `;
    const lbImg = overlay.querySelector('[data-lb-img]');
    if (lbImg) {
      lbImg.addEventListener('error', () => {
        const fb = document.createElement('div');
        fb.className = 'text-center text-slate-200 space-y-2';
        fb.innerHTML = `<div class="text-sm">ไฟล์นี้ไม่ใช่รูปภาพหรือไม่สามารถแสดงตัวอย่างได้</div><a href="${escapeHtml(url)}" target="_blank" rel="noopener" class="btn-primary btn-sm">เปิดไฟล์ในแท็บใหม่</a>`;
        lbImg.replaceWith(fb);
      });
    }
    overlay.querySelector('[data-lb-close]')?.addEventListener('click', cleanup);
    overlay.querySelector('[data-lb-prev]')?.addEventListener('click', () => {
      idx = (idx - 1 + photos.length) % photos.length;
      render();
    });
    overlay.querySelector('[data-lb-next]')?.addEventListener('click', () => {
      idx = (idx + 1) % photos.length;
      render();
    });
    refreshIcons();
  };

  const onKey = (e) => {
    if (e.key === 'Escape') cleanup();
    else if (e.key === 'ArrowLeft' && photos.length > 1) {
      idx = (idx - 1 + photos.length) % photos.length;
      render();
    } else if (e.key === 'ArrowRight' && photos.length > 1) {
      idx = (idx + 1) % photos.length;
      render();
    }
  };
  const cleanup = () => {
    window.removeEventListener('keydown', onKey);
    overlay.remove();
  };
  window.addEventListener('keydown', onKey);
  root.appendChild(overlay);
  render();
}

export function loadingState(text = 'กำลังโหลดข้อมูล...') {
  return `
    <div class="space-y-4 py-2" aria-busy="true" aria-label="${escapeHtml(text)}">
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="card p-4 space-y-2.5"><div class="skeleton h-3 w-24"></div><div class="skeleton h-7 w-16"></div></div>
        <div class="card p-4 space-y-2.5"><div class="skeleton h-3 w-28"></div><div class="skeleton h-7 w-20"></div></div>
        <div class="card p-4 space-y-2.5"><div class="skeleton h-3 w-20"></div><div class="skeleton h-7 w-14"></div></div>
        <div class="card p-4 space-y-2.5"><div class="skeleton h-3 w-24"></div><div class="skeleton h-7 w-16"></div></div>
      </div>
      <div class="card p-5 space-y-3">
        <div class="flex items-center justify-between">
          <div class="skeleton h-4 w-44"></div>
          <div class="text-xs text-slate-400">${escapeHtml(text)}</div>
        </div>
        <div class="skeleton h-10 w-full"></div>
        <div class="skeleton h-10 w-full"></div>
        <div class="skeleton h-10 w-5/6"></div>
        <div class="skeleton h-10 w-4/5"></div>
      </div>
    </div>
  `;
}

/**
 * ผูกช่องค้นหาแบบแสดงผลทันที (Live Search) รองรับการพิมพ์ภาษาไทย (IME composition)
 * โดยหน่วงเวลาเล็กน้อย (Debounce) เพื่อลดการยิง API ถี่เกินไปโดยไม่ทำให้ช่องพิมพ์หลุดโฟกัส
 */
export function bindLiveSearch(inputEl, onSearch, delayMs = 220) {
  if (!inputEl) return;
  let timer = null;
  let composing = false;

  const trigger = () => {
    clearTimeout(timer);
    timer = setTimeout(() => onSearch(inputEl.value.trim()), delayMs);
  };

  inputEl.addEventListener('compositionstart', () => {
    composing = true;
  });
  inputEl.addEventListener('compositionend', () => {
    composing = false;
    trigger();
  });
  inputEl.addEventListener('input', () => {
    if (!composing) trigger();
  });
}

/**
 * สร้างช่องเลือกจังหวัดแบบพิมพ์ค้นหาและคลิกเลือกได้ทันที (77 จังหวัด)
 */
export function renderProvincePicker({
  name = 'licenseProvince',
  value = '',
  placeholder = 'พิมพ์ค้นหา หรือเลือกจังหวัดป้ายทะเบียน...',
  required = false,
} = {}) {
  return `
    <div class="relative" data-province-picker>
      <div class="relative">
        <input
          type="text"
          name="${escapeHtml(name)}"
          value="${escapeHtml(value || '')}"
          autocomplete="off"
          ${required ? 'required' : ''}
          placeholder="${escapeHtml(placeholder)}"
          data-province-input
          class="input-field pr-14"
        />
        <button
          type="button"
          data-province-clear
          title="ล้างจังหวัด"
          class="${value ? '' : 'hidden'} absolute right-7 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
        >&times;</button>
        <button
          type="button"
          data-province-toggle
          title="เปิดรายชื่อจังหวัด"
          class="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
        >
          <i data-lucide="chevron-down" class="w-4 h-4"></i>
        </button>
      </div>
      <div
        data-province-menu
        class="hidden absolute left-0 right-0 mt-1 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl z-50 py-1 text-sm"
      ></div>
    </div>
  `;
}

/**
 * ผูกการทำงานให้ทุกช่อง [data-province-picker] ภายใน container/modal
 */
export function bindProvincePickers(rootEl) {
  if (!rootEl) return;
  const BKK_ALIASES = ['กทม', 'กทม.', 'กรุงเทพ', 'กรุงเทพฯ', 'bkk'];

  rootEl.querySelectorAll('[data-province-picker]').forEach((wrap) => {
    const input = wrap.querySelector('[data-province-input]');
    const menu = wrap.querySelector('[data-province-menu]');
    const clearBtn = wrap.querySelector('[data-province-clear]');
    const toggleBtn = wrap.querySelector('[data-province-toggle]');
    if (!input || !menu) return;

    let open = false;

    function syncClearBtn() {
      if (clearBtn) clearBtn.classList.toggle('hidden', !input.value.trim());
    }

    function filterProvinces(query) {
      const q = String(query || '').trim().toLowerCase();
      if (!q) return THAI_PROVINCES;
      const isBkkAlias = BKK_ALIASES.some((a) => a.includes(q) || q.includes(a));
      const isBetongAlias = 'betong'.includes(q) || 'ยะลา'.includes(q);
      return THAI_PROVINCES.filter(
        (p) =>
          p.toLowerCase().includes(q) ||
          (isBkkAlias && p === 'กรุงเทพมหานคร') ||
          (isBetongAlias && p === 'เบตง')
      );
    }

    function renderMenu(query = '') {
      const matches = filterProvinces(query);
      const current = input.value.trim();
      if (!matches.length) {
        menu.innerHTML = `<div class="px-3 py-2 text-xs text-slate-400">ไม่พบจังหวัดที่ค้นหา</div>`;
      } else {
        menu.innerHTML = matches
          .map(
            (p) => `
          <button
            type="button"
            data-province-opt="${escapeHtml(p)}"
            class="w-full text-left px-3 py-1.5 hover:bg-blue-50 hover:text-[#1D4ED8] flex items-center justify-between ${
              p === current ? 'bg-blue-50/80 text-[#1D4ED8] font-semibold' : 'text-slate-700'
            }"
          >
            <span>${escapeHtml(p)}</span>
            ${p === current ? '<span class="text-xs">✓</span>' : ''}
          </button>
        `
          )
          .join('');
        menu.querySelectorAll('[data-province-opt]').forEach((optBtn) => {
          optBtn.addEventListener('mousedown', (ev) => {
            ev.preventDefault();
            input.value = optBtn.dataset.provinceOpt;
            syncClearBtn();
            closeMenu();
          });
        });
      }
    }

    function openMenu(showAll = false) {
      open = true;
      renderMenu(showAll ? '' : input.value);
      menu.classList.remove('hidden');
    }

    function closeMenu() {
      open = false;
      menu.classList.add('hidden');
    }

    input.addEventListener('focus', () => openMenu(false));
    input.addEventListener('input', () => {
      syncClearBtn();
      openMenu(false);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeMenu();
      } else if (e.key === 'Enter' && open) {
        const matches = filterProvinces(input.value);
        if (matches.length >= 1) {
          e.preventDefault();
          input.value = matches[0];
          syncClearBtn();
          closeMenu();
        }
      }
    });
    input.addEventListener('blur', () => {
      setTimeout(closeMenu, 140);
    });

    toggleBtn?.addEventListener('mousedown', (e) => {
      e.preventDefault();
      if (open) closeMenu();
      else {
        input.focus();
        openMenu(true);
      }
    });

    clearBtn?.addEventListener('mousedown', (e) => {
      e.preventDefault();
      input.value = '';
      syncClearBtn();
      input.focus();
      openMenu(true);
    });

    syncClearBtn();
  });
}

/**
 * สร้างช่องค้นหาและเลือกอะไหล่/ชุดแต่ง "เฉพาะที่มีในสต็อกพร้อมขาย (sellableQty > 0)"
 * รองรับการค้นหาแบบ Real-time ผ่าน API (/api/products?stockStatus=IN_STOCK) เพื่อรองรับสินค้ารายการจำนวนมากในอนาคต
 */
export function renderInStockProductPicker({
  name = 'productId',
  id = '',
  category = '',
  showPrice = false,
  placeholder = 'พิมพ์ค้นหา SKU, ชื่ออะไหล่/ชุดแต่ง, รุ่นรถ (เฉพาะมีสต็อก)...',
  inputClass = '',
} = {}) {
  return `
    <div
      class="relative"
      data-product-picker
      ${id ? `id="${escapeHtml(id)}"` : ''}
      data-picker-category="${escapeHtml(category)}"
      data-picker-show-price="${showPrice ? '1' : '0'}"
    >
      <input type="hidden" name="${escapeHtml(name)}" value="" data-product-id />
      <div class="relative">
        <input
          type="text"
          autocomplete="off"
          placeholder="${escapeHtml(placeholder)}"
          data-product-search
          class="input-field pr-14 ${inputClass}"
        />
        <button
          type="button"
          data-product-clear
          title="ล้างรายการที่เลือก"
          class="hidden absolute right-7 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
        >&times;</button>
        <button
          type="button"
          data-product-toggle
          title="เปิดรายการสินค้าที่มีในสต็อก"
          class="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
        >
          <i data-lucide="search" class="w-4 h-4"></i>
        </button>
      </div>
      <div
        data-product-menu
        class="hidden absolute left-0 right-0 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl z-50 py-1 text-xs"
      ></div>
    </div>
  `;
}

/**
 * ผูกการทำงานให้ทุกช่อง [data-product-picker] ภายใน container/modal
 * คืนค่า map ของ controller helpers ต่อแต่ละ picker (รองรับ getSelected(), clear())
 */
export function bindInStockProductPickers(rootEl, { onSelect = null } = {}) {
  const controllers = new Map();
  if (!rootEl) return controllers;

  rootEl.querySelectorAll('[data-product-picker]').forEach((wrap) => {
    const hiddenId = wrap.querySelector('[data-product-id]');
    const searchInput = wrap.querySelector('[data-product-search]');
    const menu = wrap.querySelector('[data-product-menu]');
    const clearBtn = wrap.querySelector('[data-product-clear]');
    const toggleBtn = wrap.querySelector('[data-product-toggle]');
    if (!hiddenId || !searchInput || !menu) return;

    const category = wrap.dataset.pickerCategory || '';
    const showPrice = wrap.dataset.pickerShowPrice === '1';

    let isOpen = false;
    let timer = null;
    let composing = false;
    let reqSeq = 0;
    let latestItems = [];
    let selectedProduct = null;

    function syncClearBtn() {
      if (clearBtn) {
        clearBtn.classList.toggle('hidden', !searchInput.value.trim() && !hiddenId.value);
      }
    }

    function selectProduct(prod) {
      selectedProduct = prod;
      hiddenId.value = prod._id;
      searchInput.value = `${prod.sku} - ${prod.name} (คงเหลือ ${fmtInt(prod.sellableQty)} ${prod.unit || 'ชิ้น'})`;
      syncClearBtn();
      closeMenu();

      // Auto-sync adjacent qty input max if inside the same form
      const form = wrap.closest('form');
      const qtyInput = form?.querySelector('input[name="qty"]');
      if (qtyInput && Number(prod.sellableQty) > 0) {
        qtyInput.max = String(prod.sellableQty);
        if (Number(qtyInput.value || 1) > Number(prod.sellableQty)) {
          qtyInput.value = String(prod.sellableQty);
        }
      }

      if (typeof onSelect === 'function') {
        onSelect(prod, wrap);
      }
    }

    function clearSelection({ focus = false } = {}) {
      selectedProduct = null;
      hiddenId.value = '';
      searchInput.value = '';
      const form = wrap.closest('form');
      const qtyInput = form?.querySelector('input[name="qty"]');
      if (qtyInput) qtyInput.removeAttribute('max');
      syncClearBtn();
      if (focus) {
        searchInput.focus();
        openAndFetch('');
      }
    }

    function closeMenu() {
      isOpen = false;
      menu.classList.add('hidden');
    }

    async function fetchAndRender(query = '') {
      const seq = ++reqSeq;
      menu.innerHTML = `<div class="px-3 py-3 text-slate-400 text-center">กำลังค้นหาสินค้าที่มีในสต็อก...</div>`;
      try {
        const params = { stockStatus: 'IN_STOCK', limit: 50 };
        if (category) params.category = category;
        if (query && query.trim()) params.search = query.trim();

        const res = await api.get('/api/products', params);
        if (seq !== reqSeq || !isOpen) return;

        const items = (res.data || []).filter((p) => Number(p.sellableQty || 0) > 0);
        latestItems = items;
        const total = Number(res.total || items.length);

        if (!items.length) {
          menu.innerHTML = `<div class="px-3 py-4 text-center text-slate-400">${
            query.trim()
              ? 'ไม่พบอะไหล่/ชุดแต่งที่มีในสต็อกตรงกับคำค้นหา'
              : 'ยังไม่มีสินค้าคงเหลือในสต็อกพร้อมขาย'
          }</div>`;
          return;
        }

        menu.innerHTML = `
          ${items
            .map(
              (p) => `
            <button
              type="button"
              data-prod-opt="${p._id}"
              class="w-full text-left px-3 py-2 hover:bg-blue-50 transition flex items-start justify-between gap-2 border-b border-slate-100 last:border-b-0 ${
                selectedProduct?._id === p._id ? 'bg-blue-50/80' : ''
              }"
            >
              <div class="min-w-0 flex-1">
                <div class="font-semibold text-slate-900 truncate">${escapeHtml(p.name)}</div>
                <div class="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                  <span class="tabular-nums font-medium text-slate-600">${escapeHtml(p.sku)}</span>
                  <span class="px-1.5 py-0.2 rounded bg-slate-100 text-slate-600">${escapeHtml(DOC_TYPE_LABELS[p.category] || p.category)}</span>
                  ${
                    (p.compatibleModels || []).length
                      ? `<span class="truncate text-slate-400">รุ่น: ${escapeHtml(p.compatibleModels.slice(0, 2).join(', '))}</span>`
                      : ''
                  }
                </div>
              </div>
              <div class="text-right shrink-0 tabular-nums">
                <div class="font-bold text-emerald-700">เหลือ ${fmtInt(p.sellableQty)} ${escapeHtml(p.unit || 'ชิ้น')}</div>
                ${showPrice ? `<div class="text-[11px] text-[#1D4ED8] font-semibold">฿${fmtInt(p.sellingPrice)}</div>` : ''}
              </div>
            </button>
          `
            )
            .join('')}
          ${
            total > items.length
              ? `<div class="px-3 py-1.5 bg-slate-50 text-[11px] text-slate-500 text-center border-t border-slate-100">แสดง ${items.length} จากทั้งหมด ${fmtInt(total)} รายการที่มีสต็อก — พิมพ์คำค้นหาเพิ่มเติมเพื่อกรองให้แคบลง</div>`
              : ''
          }
        `;

        menu.querySelectorAll('[data-prod-opt]').forEach((btn) => {
          btn.addEventListener('mousedown', (ev) => {
            ev.preventDefault();
            const found = latestItems.find((x) => x._id === btn.dataset.prodOpt);
            if (found) selectProduct(found);
          });
        });
      } catch (err) {
        if (seq !== reqSeq) return;
        menu.innerHTML = `<div class="px-3 py-3 text-rose-600 text-center">${escapeHtml(err.message || 'โหลดรายการสินค้าไม่สำเร็จ')}</div>`;
      }
    }

    function openAndFetch(query = '') {
      isOpen = true;
      menu.classList.remove('hidden');
      clearTimeout(timer);
      timer = setTimeout(() => fetchAndRender(query), query ? 180 : 0);
    }

    searchInput.addEventListener('focus', () => {
      openAndFetch(selectedProduct ? '' : searchInput.value);
    });
    searchInput.addEventListener('compositionstart', () => {
      composing = true;
    });
    searchInput.addEventListener('compositionend', () => {
      composing = false;
      selectedProduct = null;
      hiddenId.value = '';
      syncClearBtn();
      openAndFetch(searchInput.value);
    });
    searchInput.addEventListener('input', () => {
      selectedProduct = null;
      hiddenId.value = '';
      syncClearBtn();
      if (!composing) openAndFetch(searchInput.value);
    });
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeMenu();
      } else if (e.key === 'Enter' && isOpen && !hiddenId.value && latestItems.length > 0) {
        e.preventDefault();
        selectProduct(latestItems[0]);
      }
    });
    searchInput.addEventListener('blur', () => {
      setTimeout(closeMenu, 160);
    });

    toggleBtn?.addEventListener('mousedown', (e) => {
      e.preventDefault();
      if (isOpen) {
        closeMenu();
      } else {
        searchInput.focus();
        openAndFetch(selectedProduct ? '' : searchInput.value);
      }
    });

    clearBtn?.addEventListener('mousedown', (e) => {
      e.preventDefault();
      clearSelection({ focus: true });
    });

    const ctrl = {
      getSelected: () => selectedProduct,
      clear: clearSelection,
    };
    controllers.set(wrap.id || wrap, ctrl);
    syncClearBtn();
  });

  return controllers;
}

/**
 * แสดง Pop-up หลังทำรายการซื้อ-ขายเสร็จ พร้อมปุ่มพิมพ์สัญญาซื้อขาย & แบบคำขอโอน ขส.บ. 10 ทันที
 * หากระบุ source (PURCHASE | SALE | DELIVERY) และ sourceId ระบบจะดึงข้อมูลผู้ซื้อ ผู้ขาย รถ และบริษัทลงแบบฟอร์มให้อัตโนมัติ
 */
export function openBlankTransferPrintModal({
  title = 'ทำรายการสำเร็จ — พิมพ์เอกสารซื้อขายและโอนกรรมสิทธิ์',
  subtitle = 'ระบบดึงข้อมูลผู้ซื้อ ผู้ขาย ข้อมูลรถ และบริษัทลงในแบบฟอร์ม A4 ให้อัตโนมัติ (สามารถสลับเป็นแบบเปล่าหรือโอนลอยได้ในหน้าพิมพ์)',
  source = '',
  sourceId = '',
  primaryPrint = null,
} = {}) {
  const extraQs = source && sourceId ? `source=${encodeURIComponent(source)}` : '';
  const hasAuto = Boolean(extraQs);

  openModal({
    title,
    subtitle,
    size: 'md',
    bodyHtml: `
      <div class="space-y-3 text-sm">
        <div class="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 flex items-center gap-2.5">
          <i data-lucide="check-circle-2" class="w-5 h-5 text-emerald-600 shrink-0"></i>
          <div class="text-xs leading-relaxed">
            บันทึกรายการเรียบร้อยแล้ว ${
              hasAuto
                ? 'กดพิมพ์เอกสารทั้ง 2 ฉบับด้านล่างได้ทันที ระบบกรอกข้อมูลผู้ซื้อ ผู้ขาย รถ และบริษัทให้อัตโนมัติ'
                : 'สามารถกดพิมพ์เอกสารทั้ง 2 ฉบับด้านล่างได้ทันที'
            }
          </div>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button type="button" id="bf-print-contract" class="p-3.5 rounded-xl border border-slate-200 hover:border-[#1D4ED8] hover:bg-blue-50/50 text-left transition flex items-start gap-3">
            <div class="w-9 h-9 rounded-lg bg-blue-100 text-[#1D4ED8] flex items-center justify-center shrink-0">
              <i data-lucide="file-text" class="w-5 h-5"></i>
            </div>
            <div>
              <div class="font-display font-semibold text-slate-900 text-sm">สัญญาซื้อขายรถจักรยานยนต์</div>
              <div class="text-xs text-slate-500 mt-0.5">${hasAuto ? 'กรอกข้อมูลอัตโนมัติ • 1 หน้า A4' : 'แบบฟอร์มเปล่า 1 หน้า A4'}</div>
            </div>
          </button>

          <button type="button" id="bf-print-dlt" class="p-3.5 rounded-xl border border-slate-200 hover:border-[#1D4ED8] hover:bg-blue-50/50 text-left transition flex items-start gap-3">
            <div class="w-9 h-9 rounded-lg bg-indigo-100 text-indigo-700 flex items-center justify-center shrink-0">
              <i data-lucide="files" class="w-5 h-5"></i>
            </div>
            <div>
              <div class="font-display font-semibold text-slate-900 text-sm">แบบคำขอโอนและรับโอน</div>
              <div class="text-xs text-slate-500 mt-0.5">ขส.บ. 10 ท.-11-ท. (${hasAuto ? 'กรอกอัตโนมัติ • 2 หน้า' : '2 หน้า หน้า-หลัง'})</div>
            </div>
          </button>
        </div>

        <button type="button" id="bf-print-both" class="w-full btn-primary py-2.5 justify-center">
          <i data-lucide="printer" class="w-4 h-4"></i>
          พิมพ์ทั้ง 2 ฉบับพร้อมกัน (สัญญาซื้อขาย + ขส.บ. 10 รวม 3 หน้า A4)
        </button>

        ${
          primaryPrint?.type && primaryPrint?.id
            ? `<button type="button" id="bf-print-primary" class="w-full btn-secondary py-2 justify-center">
                <i data-lucide="file-check" class="w-4 h-4"></i>
                ${escapeHtml(primaryPrint.label || 'พิมพ์เอกสารระบบ (A4)')}
              </button>`
            : ''
        }
      </div>
    `,
    footerHtml: `<button type="button" data-close-modal class="btn-secondary">ปิดหน้าต่าง</button>`,
    onMount(ov) {
      ov.querySelector('#bf-print-contract').onclick = () =>
        openPrintWindow('BLANK_SALE_CONTRACT', sourceId, extraQs);
      ov.querySelector('#bf-print-dlt').onclick = () =>
        openPrintWindow('BLANK_DLT_TRANSFER', sourceId, extraQs);
      ov.querySelector('#bf-print-both').onclick = () =>
        openPrintWindow('BLANK_BOTH_FORMS', sourceId, extraQs);
      if (primaryPrint?.type && primaryPrint?.id) {
        ov.querySelector('#bf-print-primary').onclick = () =>
          openPrintWindow(primaryPrint.type, primaryPrint.id);
      }
    },
  });
}

/**
 * สร้างช่อง DropBox แบบพิมพ์ค้นหาได้ทันที (รองรับทั้งเลือกจากรายการและโหมดพิมพ์ค่าเอง)
 */
export function renderSearchableSelect({
  id = '',
  name = '',
  value = '',
  label = '',
  placeholder = 'พิมพ์ค้นหา หรือคลิกเลือกรายการ...',
  inputClass = '',
  dataAttrs = '',
} = {}) {
  return `
    <div class="relative" data-search-select ${id ? `id="${escapeHtml(id)}"` : ''} ${dataAttrs}>
      <input type="hidden" ${name ? `name="${escapeHtml(name)}"` : ''} value="${escapeHtml(value || '')}" data-ss-value />
      <div class="relative">
        <input
          type="text"
          autocomplete="off"
          value="${escapeHtml(label || '')}"
          placeholder="${escapeHtml(placeholder)}"
          data-ss-input
          class="input-field pr-12 ${inputClass}"
        />
        <button
          type="button"
          data-ss-clear
          title="ล้างค่าที่เลือก"
          class="${label || value ? '' : 'hidden'} absolute right-6 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
        >&times;</button>
        <button
          type="button"
          data-ss-toggle
          title="เปิดรายการตัวเลือก"
          class="absolute right-1 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
        >
          <i data-lucide="chevron-down" class="w-4 h-4"></i>
        </button>
      </div>
      <div
        data-ss-menu
        class="hidden absolute left-0 right-0 mt-1 max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl z-50 py-1 text-xs"
      ></div>
    </div>
  `;
}

/**
 * ผูกการทำงานให้ช่อง [data-search-select] รองรับการพิมพ์ค้นหาภาษาไทย-อังกฤษแบบ Real-time
 */
export function bindSearchableSelect(
  wrap,
  {
    options = [],
    value = '',
    allowCustom = false,
    emptyText = 'ไม่พบรายการที่ค้นหา',
    onSelect = null,
  } = {}
) {
  if (!wrap) return null;
  const hiddenVal = wrap.querySelector('[data-ss-value]');
  const input = wrap.querySelector('[data-ss-input]');
  const menu = wrap.querySelector('[data-ss-menu]');
  const clearBtn = wrap.querySelector('[data-ss-clear]');
  const toggleBtn = wrap.querySelector('[data-ss-toggle]');
  if (!hiddenVal || !input || !menu) return null;

  let currentOptions = Array.isArray(options) ? options : [];
  let selectedValue = value !== undefined && value !== null ? String(value) : String(hiddenVal.value || '');
  let selectedOption = currentOptions.find((o) => String(o.value) === selectedValue) || null;
  let isOpen = false;
  let composing = false;
  let dirtyTyped = false;

  function syncClearBtn() {
    if (clearBtn) {
      clearBtn.classList.toggle('hidden', !input.value.trim() && !hiddenVal.value);
    }
  }

  function applySelection(opt, { emit = true } = {}) {
    selectedOption = opt || null;
    selectedValue = opt ? String(opt.value) : '';
    hiddenVal.value = selectedValue;
    input.value = opt ? String(opt.label || opt.value) : '';
    dirtyTyped = false;
    syncClearBtn();
    closeMenu();
    if (emit && typeof onSelect === 'function') {
      onSelect(selectedValue, selectedOption);
    }
  }

  function filterOptions(query = '') {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return currentOptions;
    return currentOptions.filter((o) => {
      const hay = `${o.label || ''} ${o.sublabel || ''} ${o.badge || ''} ${o.searchText || ''} ${o.value || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }

  function renderMenu(query = '') {
    const matches = filterOptions(query);
    if (!matches.length) {
      menu.innerHTML = `<div class="px-3 py-3 text-center text-slate-400">${escapeHtml(emptyText)}</div>`;
      return matches;
    }
    menu.innerHTML = matches
      .map((o) => {
        const isSel = String(o.value) === selectedValue;
        return `
          <button
            type="button"
            data-ss-opt="${escapeHtml(String(o.value))}"
            class="w-full text-left px-3 py-2 hover:bg-blue-50 transition flex items-center justify-between gap-2 border-b border-slate-100 last:border-b-0 ${
              isSel ? 'bg-blue-50/80 text-[#1D4ED8]' : 'text-slate-700'
            }"
          >
            <div class="min-w-0 flex-1">
              <div class="font-semibold truncate ${isSel ? 'text-[#1D4ED8]' : 'text-slate-900'}">${escapeHtml(o.label)}</div>
              ${o.sublabel ? `<div class="text-[11px] text-slate-500 truncate">${escapeHtml(o.sublabel)}</div>` : ''}
            </div>
            <div class="shrink-0 flex items-center gap-1.5">
              ${o.badge ? `<span class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-medium whitespace-nowrap">${escapeHtml(o.badge)}</span>` : ''}
              ${isSel ? '<span class="text-xs font-bold text-[#1D4ED8]">✓</span>' : ''}
            </div>
          </button>
        `;
      })
      .join('');

    menu.querySelectorAll('[data-ss-opt]').forEach((btn) => {
      btn.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
        const opt = currentOptions.find((x) => String(x.value) === btn.dataset.ssOpt);
        if (opt) applySelection(opt, { emit: true });
      });
    });
    return matches;
  }

  function openMenu(showAll = false) {
    isOpen = true;
    renderMenu(showAll ? '' : input.value);
    menu.classList.remove('hidden');
  }

  function closeMenu() {
    isOpen = false;
    menu.classList.add('hidden');
  }

  input.addEventListener('focus', () => {
    dirtyTyped = false;
    openMenu(true);
    if (input.value) {
      setTimeout(() => {
        try {
          input.select();
        } catch {
          // ignore
        }
      }, 0);
    }
  });
  input.addEventListener('compositionstart', () => {
    composing = true;
  });
  input.addEventListener('compositionend', () => {
    composing = false;
    dirtyTyped = true;
    if (allowCustom) {
      selectedValue = input.value.trim();
      hiddenVal.value = selectedValue;
      selectedOption = currentOptions.find((o) => String(o.value) === selectedValue) || null;
      if (typeof onSelect === 'function') onSelect(selectedValue, selectedOption);
    }
    syncClearBtn();
    openMenu(false);
  });
  input.addEventListener('input', () => {
    dirtyTyped = true;
    if (allowCustom) {
      selectedValue = input.value;
      hiddenVal.value = selectedValue;
      selectedOption = currentOptions.find((o) => String(o.value) === selectedValue.trim()) || null;
      if (typeof onSelect === 'function') onSelect(selectedValue, selectedOption);
    }
    syncClearBtn();
    if (!composing) openMenu(false);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeMenu();
    } else if (e.key === 'Enter' && isOpen) {
      const matches = filterOptions(dirtyTyped ? input.value : '');
      if (matches.length >= 1) {
        e.preventDefault();
        applySelection(matches[0], { emit: true });
      }
    }
  });
  input.addEventListener('blur', () => {
    setTimeout(() => {
      closeMenu();
      if (!allowCustom && dirtyTyped) {
        if (!input.value.trim()) {
          applySelection(null, { emit: true });
        } else if (selectedOption) {
          input.value = String(selectedOption.label || selectedOption.value);
          dirtyTyped = false;
          syncClearBtn();
        } else {
          input.value = '';
          hiddenVal.value = '';
          selectedValue = '';
          dirtyTyped = false;
          syncClearBtn();
        }
      }
    }, 150);
  });

  toggleBtn?.addEventListener('mousedown', (e) => {
    e.preventDefault();
    if (isOpen) {
      closeMenu();
    } else {
      input.focus();
      openMenu(true);
    }
  });

  clearBtn?.addEventListener('mousedown', (e) => {
    e.preventDefault();
    applySelection(null, { emit: true });
    input.focus();
    openMenu(true);
  });

  if (selectedOption) {
    hiddenVal.value = String(selectedOption.value);
    input.value = String(selectedOption.label || selectedOption.value);
  } else if (allowCustom && selectedValue) {
    hiddenVal.value = selectedValue;
    input.value = selectedValue;
  }
  syncClearBtn();

  return {
    getValue: () => hiddenVal.value,
    getSelected: () => selectedOption,
    setValue: (nextVal, { emit = false } = {}) => {
      const strVal = nextVal !== undefined && nextVal !== null ? String(nextVal) : '';
      const found = currentOptions.find((o) => String(o.value) === strVal) || null;
      if (found) {
        applySelection(found, { emit });
      } else if (allowCustom) {
        selectedOption = null;
        selectedValue = strVal;
        hiddenVal.value = strVal;
        input.value = strVal;
        dirtyTyped = false;
        syncClearBtn();
        if (emit && typeof onSelect === 'function') onSelect(strVal, null);
      } else {
        applySelection(null, { emit });
      }
    },
    setOptions: (nextOptions, nextValue = '') => {
      currentOptions = Array.isArray(nextOptions) ? nextOptions : [];
      const strVal = nextValue !== undefined && nextValue !== null ? String(nextValue) : '';
      const found = currentOptions.find((o) => String(o.value) === strVal) || null;
      if (found) {
        applySelection(found, { emit: false });
      } else if (allowCustom) {
        selectedOption = null;
        selectedValue = strVal;
        hiddenVal.value = strVal;
        input.value = strVal;
        syncClearBtn();
      } else {
        applySelection(null, { emit: false });
      }
    },
    clear: () => applySelection(null, { emit: true }),
  };
}

/**
 * สร้างช่องค้นหาและเลือกสินค้า/อะไหล่ "ทั้งหมดในคลัง (รวมที่หมดสต็อก)" สำหรับใบสั่งซื้อ PO
 * รองรับการค้นหาแบบ Real-time ผ่าน API (/api/products?search=...)
 */
export function renderCatalogProductPicker({
  name = 'productId',
  id = '',
  value = '',
  displayText = '',
  category = '',
  placeholder = 'พิมพ์ค้นหา SKU, ชื่อสินค้า/อะไหล่, รุ่นรถ...',
  inputClass = '',
  dataAttrs = '',
} = {}) {
  return `
    <div
      class="relative"
      data-catalog-product-picker
      ${id ? `id="${escapeHtml(id)}"` : ''}
      data-picker-category="${escapeHtml(category)}"
      ${dataAttrs}
    >
      <input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value || '')}" data-cp-id />
      <div class="relative">
        <input
          type="text"
          autocomplete="off"
          value="${escapeHtml(displayText || '')}"
          placeholder="${escapeHtml(placeholder)}"
          data-cp-search
          class="input-field pr-12 ${inputClass}"
        />
        <button
          type="button"
          data-cp-clear
          title="ล้างสินค้าที่เลือก"
          class="${displayText || value ? '' : 'hidden'} absolute right-6 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
        >&times;</button>
        <button
          type="button"
          data-cp-toggle
          title="เปิดรายการสินค้าทั้งหมด"
          class="absolute right-1 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700"
        >
          <i data-lucide="search" class="w-3.5 h-3.5"></i>
        </button>
      </div>
      <div
        data-cp-menu
        class="hidden absolute left-0 right-0 mt-1 max-h-64 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl z-50 py-1 text-xs"
      ></div>
    </div>
  `;
}

/**
 * ผูกการทำงานให้ทุกช่อง [data-catalog-product-picker] ภายใน container/modal
 */
export function bindCatalogProductPickers(rootEl, { onSelect = null } = {}) {
  const controllers = new Map();
  if (!rootEl) return controllers;

  rootEl.querySelectorAll('[data-catalog-product-picker]').forEach((wrap) => {
    const hiddenId = wrap.querySelector('[data-cp-id]');
    const searchInput = wrap.querySelector('[data-cp-search]');
    const menu = wrap.querySelector('[data-cp-menu]');
    const clearBtn = wrap.querySelector('[data-cp-clear]');
    const toggleBtn = wrap.querySelector('[data-cp-toggle]');
    if (!hiddenId || !searchInput || !menu) return;

    const category = wrap.dataset.pickerCategory || '';
    let isOpen = false;
    let timer = null;
    let composing = false;
    let reqSeq = 0;
    let latestItems = [];
    let selectedProduct = null;
    let lastValidLabel = searchInput.value || '';
    let dirtyTyped = false;

    function syncClearBtn() {
      if (clearBtn) {
        clearBtn.classList.toggle('hidden', !searchInput.value.trim() && !hiddenId.value);
      }
    }

    function selectProduct(prod) {
      selectedProduct = prod;
      hiddenId.value = prod._id;
      lastValidLabel = `${prod.sku} - ${prod.name}`;
      searchInput.value = lastValidLabel;
      dirtyTyped = false;
      syncClearBtn();
      closeMenu();
      if (typeof onSelect === 'function') {
        onSelect(prod, wrap);
      }
    }

    function clearSelection({ focus = false } = {}) {
      selectedProduct = null;
      hiddenId.value = '';
      lastValidLabel = '';
      searchInput.value = '';
      dirtyTyped = false;
      syncClearBtn();
      if (typeof onSelect === 'function') {
        onSelect(null, wrap);
      }
      if (focus) {
        searchInput.focus();
        openAndFetch('');
      }
    }

    function closeMenu() {
      isOpen = false;
      menu.classList.add('hidden');
    }

    async function fetchAndRender(query = '') {
      const seq = ++reqSeq;
      menu.innerHTML = `<div class="px-3 py-3 text-slate-400 text-center">กำลังค้นหารายการสินค้า...</div>`;
      try {
        const params = { limit: 50 };
        if (category) params.category = category;
        if (query && query.trim()) params.search = query.trim();

        const res = await api.get('/api/products', params);
        if (seq !== reqSeq || !isOpen) return;

        const items = res.data || [];
        latestItems = items;
        const total = Number(res.total || items.length);

        if (!items.length) {
          menu.innerHTML = `<div class="px-3 py-4 text-center text-slate-400">ไม่พบสินค้าที่ตรงกับคำค้นหา</div>`;
          return;
        }

        menu.innerHTML = `
          ${items
            .map((p) => {
              const isSelected = String(hiddenId.value) === String(p._id);
              const isLow = Number(p.sellableQty || 0) <= Number(p.reorderPoint || 0);
              return `
            <button
              type="button"
              data-cp-opt="${p._id}"
              class="w-full text-left px-3 py-2 hover:bg-blue-50 transition flex items-start justify-between gap-2 border-b border-slate-100 last:border-b-0 ${
                isSelected ? 'bg-blue-50/80' : ''
              }"
            >
              <div class="min-w-0 flex-1">
                <div class="font-semibold text-slate-900 truncate">${escapeHtml(p.name)}</div>
                <div class="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                  <span class="tabular-nums font-medium text-slate-600">${escapeHtml(p.sku)}</span>
                  <span class="px-1.5 rounded bg-slate-100 text-slate-600">${escapeHtml(DOC_TYPE_LABELS[p.category] || p.category)}</span>
                  ${
                    (p.compatibleModels || []).length
                      ? `<span class="truncate text-slate-400">รุ่น: ${escapeHtml(p.compatibleModels.slice(0, 2).join(', '))}</span>`
                      : ''
                  }
                </div>
              </div>
              <div class="text-right shrink-0 tabular-nums">
                <div class="font-bold ${isLow ? 'text-rose-600' : 'text-emerald-700'}">คงเหลือ ${fmtInt(p.sellableQty)} ${escapeHtml(p.unit || 'ชิ้น')}</div>
                ${p.avgCost !== undefined ? `<div class="text-[11px] text-slate-500">ทุนเดิม ฿${fmtMoney(p.avgCost)}</div>` : ''}
              </div>
            </button>
          `;
            })
            .join('')}
          ${
            total > items.length
              ? `<div class="px-3 py-1.5 bg-slate-50 text-[11px] text-slate-500 text-center border-t border-slate-100">แสดง ${items.length} จากทั้งหมด ${fmtInt(total)} รายการ — พิมพ์คำค้นหาเพิ่มเพื่อกรอง</div>`
              : ''
          }
        `;

        menu.querySelectorAll('[data-cp-opt]').forEach((btn) => {
          btn.addEventListener('mousedown', (ev) => {
            ev.preventDefault();
            const found = latestItems.find((x) => x._id === btn.dataset.cpOpt);
            if (found) selectProduct(found);
          });
        });
      } catch (err) {
        if (seq !== reqSeq) return;
        menu.innerHTML = `<div class="px-3 py-3 text-rose-600 text-center">${escapeHtml(err.message || 'โหลดรายการสินค้าไม่สำเร็จ')}</div>`;
      }
    }

    function openAndFetch(query = '') {
      isOpen = true;
      menu.classList.remove('hidden');
      clearTimeout(timer);
      timer = setTimeout(() => fetchAndRender(query), query ? 180 : 0);
    }

    searchInput.addEventListener('focus', () => {
      dirtyTyped = false;
      openAndFetch(hiddenId.value ? '' : searchInput.value);
      if (searchInput.value) {
        setTimeout(() => {
          try {
            searchInput.select();
          } catch {
            // ignore
          }
        }, 0);
      }
    });
    searchInput.addEventListener('compositionstart', () => {
      composing = true;
    });
    searchInput.addEventListener('compositionend', () => {
      composing = false;
      dirtyTyped = true;
      syncClearBtn();
      openAndFetch(searchInput.value);
    });
    searchInput.addEventListener('input', () => {
      dirtyTyped = true;
      syncClearBtn();
      if (!composing) openAndFetch(searchInput.value);
    });
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeMenu();
      } else if (e.key === 'Enter' && isOpen && latestItems.length > 0) {
        e.preventDefault();
        selectProduct(latestItems[0]);
      }
    });
    searchInput.addEventListener('blur', () => {
      setTimeout(() => {
        closeMenu();
        if (dirtyTyped) {
          if (!searchInput.value.trim()) {
            clearSelection({ focus: false });
          } else {
            searchInput.value = lastValidLabel;
            dirtyTyped = false;
            syncClearBtn();
          }
        }
      }, 160);
    });

    toggleBtn?.addEventListener('mousedown', (e) => {
      e.preventDefault();
      if (isOpen) {
        closeMenu();
      } else {
        searchInput.focus();
        openAndFetch(hiddenId.value ? '' : searchInput.value);
      }
    });
    clearBtn?.addEventListener('mousedown', (e) => {
      e.preventDefault();
      clearSelection({ focus: true });
    });

    controllers.set(wrap.id || wrap, {
      getSelected: () => selectedProduct,
      getValue: () => hiddenId.value,
      clear: clearSelection,
    });
    syncClearBtn();
  });

  return controllers;
}
