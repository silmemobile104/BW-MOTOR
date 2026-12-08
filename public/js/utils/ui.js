import { escapeHtml } from './format.js';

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

export function openModal({ title, subtitle = '', bodyHtml, footerHtml = '', size = 'lg', onMount = null }) {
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
        <div>
          <h3 class="font-display text-base font-semibold text-slate-900">${escapeHtml(title)}</h3>
          ${subtitle ? `<p class="text-xs text-slate-500 mt-0.5">${escapeHtml(subtitle)}</p>` : ''}
        </div>
        <button type="button" data-close-modal class="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition">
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

  const close = () => overlay.remove();
  overlay.querySelectorAll('[data-close-modal]').forEach((btn) => (btn.onclick = close));

  root.appendChild(overlay);
  refreshIcons();

  if (typeof onMount === 'function') {
    onMount(overlay, close);
  }
  return { overlay, close };
}

export function confirmDialog({ title, message, confirmText = 'ยืนยัน', tone = 'primary' }) {
  return new Promise((resolve) => {
    const btnClass =
      tone === 'rose' ? 'btn-rose' : tone === 'emerald' ? 'btn-emerald' : 'btn-primary';
    const { overlay, close } = openModal({
      title,
      size: 'sm',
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

export function loadingState(text = 'กำลังโหลดข้อมูล...') {
  return `
    <div class="flex flex-col items-center justify-center py-16 text-slate-500">
      <div class="w-8 h-8 border-2 border-slate-200 border-t-[#1D4ED8] rounded-full animate-spin mb-3"></div>
      <div class="text-sm">${escapeHtml(text)}</div>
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
