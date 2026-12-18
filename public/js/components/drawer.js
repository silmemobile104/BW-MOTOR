import { escapeHtml } from '../utils/format.js';
import { refreshIcons, confirmDialog } from '../utils/ui.js';

/**
 * Slide-Over Drawer (640–720px default) anchored on the right edge.
 * Never closes on outside backdrop click per standing UX requirement.
 */
export function openDrawer({
  title = '',
  subtitle = '',
  width = '680px',
  bodyHtml = '',
  footerHtml = '',
  dirtyGuard = true,
  onMount = null,
} = {}) {
  const root = document.getElementById('drawer-root') || document.getElementById('modal-root') || document.body;

  const backdrop = document.createElement('div');
  backdrop.className = 'drawer-backdrop';
  backdrop.innerHTML = `
    <aside class="drawer-panel" style="width:${escapeHtml(width)}">
      <div class="px-6 py-4 border-b border-slate-200 bg-slate-50/80 flex items-start justify-between gap-4 shrink-0">
        <div class="min-w-0">
          <h3 data-drawer-title class="font-display text-base font-semibold text-slate-900 truncate">${escapeHtml(title)}</h3>
          <p data-drawer-subtitle class="text-xs text-slate-500 mt-0.5 truncate ${subtitle ? '' : 'hidden'}">${escapeHtml(subtitle)}</p>
        </div>
        <button type="button" data-close-drawer aria-label="ปิดหน้าต่าง"
          class="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition shrink-0">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>
      </div>
      <div data-drawer-body class="flex-1 overflow-y-auto px-6 py-5">${bodyHtml}</div>
      <div data-drawer-footer class="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 shrink-0 ${
        footerHtml ? '' : 'hidden'
      }">${footerHtml}</div>
    </aside>
  `;

  let isDirty = false;
  let guardOpen = false;
  const markDirty = (e) => {
    if (!dirtyGuard || !e.isTrusted) return;
    if (e.target?.closest && !e.target.hasAttribute('data-ignore-dirty') && e.target.closest('form, [data-track-dirty]')) {
      isDirty = true;
    }
  };
  backdrop.addEventListener('input', markDirty);
  backdrop.addEventListener('change', markDirty);

  const close = () => {
    isDirty = false;
    backdrop.remove();
  };

  const requestClose = async () => {
    if (!dirtyGuard || !isDirty || guardOpen) {
      close();
      return;
    }
    guardOpen = true;
    try {
      const ok = await confirmDialog({
        title: 'ยังไม่ได้บันทึกข้อมูล',
        message: 'คุณมีการแก้ไขข้อมูลค้างอยู่ ต้องการปิดแถบด้านข้างโดยไม่บันทึกหรือไม่?',
        confirmText: 'ปิดโดยไม่บันทึก',
        tone: 'rose',
      });
      if (ok) close();
    } finally {
      guardOpen = false;
    }
  };

  backdrop.querySelectorAll('[data-close-drawer]').forEach((btn) => (btn.onclick = requestClose));

  root.appendChild(backdrop);
  refreshIcons();

  const apiObj = {
    backdrop,
    bodyEl: backdrop.querySelector('[data-drawer-body]'),
    footerEl: backdrop.querySelector('[data-drawer-footer]'),
    titleEl: backdrop.querySelector('[data-drawer-title]'),
    subtitleEl: backdrop.querySelector('[data-drawer-subtitle]'),
    close,
    setTitle(nextTitle, nextSubtitle = '') {
      this.titleEl.textContent = nextTitle || '';
      this.subtitleEl.textContent = nextSubtitle || '';
      this.subtitleEl.classList.toggle('hidden', !nextSubtitle);
    },
    setFooter(html) {
      this.footerEl.innerHTML = html || '';
      this.footerEl.classList.toggle('hidden', !html);
      this.footerEl.querySelectorAll('[data-close-drawer]').forEach((btn) => (btn.onclick = requestClose));
      refreshIcons();
    },
  };

  if (typeof onMount === 'function') {
    onMount(backdrop, close, apiObj);
  }
  return apiObj;
}
