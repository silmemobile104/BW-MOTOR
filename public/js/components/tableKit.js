import { escapeHtml } from '../utils/format.js';
import { refreshIcons } from '../utils/ui.js';

/**
 * Clickable Status Filter Pills with optional counts:
 * pills: [{ value, label, count? }]
 */
export function renderStatusPills(pills = [], activeValue = '', dataAttr = 'data-status-pill') {
  return `
    <div class="flex flex-wrap items-center gap-1.5">
      ${pills
        .map((p) => {
          const isActive = String(p.value ?? '') === String(activeValue ?? '');
          const countHtml =
            p.count !== undefined && p.count !== null
              ? `<span class="pill-count">${escapeHtml(String(p.count))}</span>`
              : '';
          return `
            <button type="button" ${dataAttr}="${escapeHtml(String(p.value ?? ''))}" class="filter-pill ${
            isActive ? 'active' : ''
          }">
              <span>${escapeHtml(p.label)}</span>${countHtml}
            </button>`;
        })
        .join('')}
    </div>
  `;
}

/**
 * Collapsible secondary row actions (⋮ button).
 * items: [{ label, icon?, attrs?, danger?, disabled?, divider?: true }]
 * Uses a single global fixed popover so it is never clipped by overflow-x-auto tables!
 */
export function renderActionMenu(items = [], ariaLabel = 'คำสั่งเพิ่มเติม') {
  const clean = (items || []).filter(Boolean);
  if (!clean.length) return '';
  const payload = encodeURIComponent(JSON.stringify(clean));
  return `
    <button type="button" class="action-menu-trigger" data-action-menu="${payload}" aria-label="${escapeHtml(ariaLabel)}" title="${escapeHtml(ariaLabel)}">
      <i data-lucide="more-vertical" class="w-4 h-4 pointer-events-none"></i>
    </button>
  `;
}

let activePopover = null;
let globalBound = false;

export function closeActionMenu() {
  if (activePopover) {
    activePopover.remove();
    activePopover = null;
  }
}

export function initGlobalActionMenus() {
  if (globalBound) return;
  globalBound = true;

  document.addEventListener('click', (e) => {
    const trigger = e.target.closest?.('[data-action-menu]');
    if (trigger) {
      e.stopPropagation();
      const sameTrigger = activePopover && activePopover._trigger === trigger;
      closeActionMenu();
      if (sameTrigger) return;

      let items = [];
      try {
        items = JSON.parse(decodeURIComponent(trigger.getAttribute('data-action-menu') || '[]'));
      } catch {
        return;
      }
      if (!items.length) return;

      const pop = document.createElement('div');
      pop.className = 'action-menu-popover';
      pop._trigger = trigger;
      pop.innerHTML = items
        .map((it) => {
          if (it.divider) return '<div class="action-menu-divider"></div>';
          return `
            <button type="button" class="action-menu-item ${it.danger ? 'danger' : ''}" ${
            it.disabled ? 'disabled' : ''
          } ${it.attrs || ''}>
              ${it.icon ? `<i data-lucide="${escapeHtml(it.icon)}" class="w-3.5 h-3.5 shrink-0"></i>` : ''}
              <span class="truncate">${escapeHtml(it.label)}</span>
            </button>`;
        })
        .join('');

      document.body.appendChild(pop);
      refreshIcons();

      // Position near trigger within viewport bounds
      const rect = trigger.getBoundingClientRect();
      const popRect = pop.getBoundingClientRect();
      let left = rect.right - popRect.width;
      if (left < 8) left = 8;
      let top = rect.bottom + 6;
      if (top + popRect.height > window.innerHeight - 8) {
        top = Math.max(8, rect.top - popRect.height - 6);
      }
      pop.style.left = `${left}px`;
      pop.style.top = `${top}px`;

      // Forward clicks on items back to any delegated listener on the module root if needed,
      // and close popover right after clicking an item.
      pop.addEventListener('click', (ev) => {
        const itemBtn = ev.target.closest('.action-menu-item');
        if (!itemBtn) return;
        const owner = trigger.closest('#main-content, #drawer-root, #modal-root') || document;
        const customAction = itemBtn.getAttribute('data-menu-dispatch');
        closeActionMenu();
        if (customAction) {
          owner.dispatchEvent(new CustomEvent('bw:menu-action', { detail: { action: customAction, dataset: { ...itemBtn.dataset }, trigger }, bubbles: true }));
        } else {
          // If module listens for clicks on `container` via delegation, re-dispatch via a temporary proxy
          // or modules listen via data-menu-dispatch / bindActionMenu.
          const detail = { dataset: { ...itemBtn.dataset }, trigger, element: itemBtn };
          owner.dispatchEvent(new CustomEvent('bw:action', { detail, bubbles: true }));
        }
      });

      activePopover = pop;
      return;
    }

    if (activePopover && !activePopover.contains(e.target)) {
      closeActionMenu();
    }
  });

  window.addEventListener('scroll', closeActionMenu, true);
  window.addEventListener('resize', closeActionMenu);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeActionMenu();
  });
}

/**
 * Helper to bind a single action-menu handler on a container without duplicating listeners.
 */
export function onActionMenu(container, handler) {
  if (!container) return;
  if (container._bwActionHandler) {
    container.removeEventListener('bw:action', container._bwActionHandler);
  }
  container._bwActionHandler = (e) => handler(e.detail.dataset, e.detail.trigger);
  container.addEventListener('bw:action', container._bwActionHandler);
}

/**
 * Standard compact 2-line Vehicle cell that opens Vehicle 360° Drawer when clicked.
 */
export function renderVehicleLink(v, { showCondition = true } = {}) {
  if (!v) return '<span class="text-slate-400">-</span>';
  const id = v._id || v.id || '';
  const title = [v.brand, v.modelSnapshot?.modelName || v.modelName, v.modelSnapshot?.subModel || v.subModel]
    .filter(Boolean)
    .join(' ');
  const cond = showCondition && v.condition ? (v.condition === 'NEW' ? 'มือ 1' : 'มือ 2') : '';
  const meta = [
    cond,
    v.licensePlate ? `ทะเบียน ${v.licensePlate}` : null,
    v.vin ? `VIN ...${String(v.vin).slice(-6)}` : null,
    v.color || null,
  ]
    .filter(Boolean)
    .join(' • ');
  if (!id) {
    return `<div><div class="font-semibold text-slate-900">${escapeHtml(title || '-')}</div><div class="text-xs text-slate-500">${escapeHtml(meta)}</div></div>`;
  }
  return `
    <button type="button" data-veh360="${escapeHtml(String(id))}" class="veh-link group block max-w-[260px]">
      <div class="font-semibold text-slate-900 group-hover:text-[#1D4ED8] truncate">${escapeHtml(title || '-')}</div>
      <div class="text-xs text-slate-500 truncate">${escapeHtml(meta || 'ดูข้อมูลรถ 360°')}</div>
    </button>
  `;
}
