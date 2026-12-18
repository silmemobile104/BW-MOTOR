import { escapeHtml } from '../utils/format.js';

export function renderSkeletonRows(cols = 6, rows = 5) {
  return Array.from({ length: rows })
    .map(
      () => `
      <tr>
        ${Array.from({ length: cols })
          .map((_, i) => `<td><div class="skeleton h-4 ${i === 0 ? 'w-32' : i === cols - 1 ? 'w-16 ml-auto' : 'w-24'}"></div></td>`)
          .join('')}
      </tr>`
    )
    .join('');
}

export function renderSkeletonCards(count = 4) {
  return `
    <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-${Math.min(4, Math.max(2, count))} gap-4">
      ${Array.from({ length: count })
        .map(
          () => `
        <div class="card p-4 space-y-2.5">
          <div class="skeleton h-3 w-24"></div>
          <div class="skeleton h-7 w-20"></div>
          <div class="skeleton h-3 w-32"></div>
        </div>`
        )
        .join('')}
    </div>`;
}

export function renderEmptyState({
  icon = 'inbox',
  title = 'ไม่พบข้อมูล',
  subtitle = 'ยังไม่มีรายการที่ตรงกับเงื่อนไขที่เลือก',
  actionHtml = '',
  compact = false,
} = {}) {
  return `
    <div class="flex flex-col items-center justify-center text-center ${compact ? 'py-8 px-4' : 'py-14 px-6'}">
      <div class="w-11 h-11 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
        <i data-lucide="${escapeHtml(icon)}" class="w-5 h-5"></i>
      </div>
      <div class="font-display text-sm font-semibold text-slate-800">${escapeHtml(title)}</div>
      ${subtitle ? `<p class="text-xs text-slate-500 mt-1 max-w-sm">${escapeHtml(subtitle)}</p>` : ''}
      ${actionHtml ? `<div class="mt-4 flex flex-wrap items-center justify-center gap-2">${actionHtml}</div>` : ''}
    </div>
  `;
}

export function renderInfoTooltip(text) {
  if (!text) return '';
  return `<span class="bw-tip" tabindex="0" aria-label="${escapeHtml(text)}">?<span class="bw-tip-box">${escapeHtml(text)}</span></span>`;
}

const KPI_ICON_TONE = {
  blue: 'bg-blue-50 text-[#1D4ED8]',
  emerald: 'bg-emerald-50 text-emerald-700',
  amber: 'bg-amber-50 text-amber-700',
  rose: 'bg-rose-50 text-rose-700',
  sky: 'bg-sky-50 text-sky-700',
  slate: 'bg-slate-100 text-slate-600',
};

const KPI_VALUE_TONE = {
  rose: 'text-rose-700',
  amber: 'text-amber-700',
  emerald: 'text-emerald-700',
  blue: 'text-[#1D4ED8]',
  sky: 'text-sky-700',
  slate: 'text-slate-900',
};

export function renderKpiCard({
  label,
  value,
  sub = '',
  unit = '',
  icon = 'activity',
  tone = 'slate',
  attrs = '',
} = {}) {
  const iconCls = KPI_ICON_TONE[tone] || KPI_ICON_TONE.slate;
  const valCls = KPI_VALUE_TONE[tone] || KPI_VALUE_TONE.slate;
  const clickable = attrs && (attrs.includes('data-route') || attrs.includes('data-kpi'));
  const tag = clickable ? 'button' : 'div';
  return `
    <${tag} ${clickable ? 'type="button"' : ''} ${attrs}
      class="card p-4 flex items-start justify-between gap-3 text-left w-full ${
        clickable ? 'hover:border-blue-300 hover:shadow-sm transition cursor-pointer' : ''
      }">
      <div class="min-w-0">
        <div class="text-xs font-medium text-slate-500 truncate">${escapeHtml(label)}</div>
        <div class="mt-1.5 flex items-baseline gap-1.5">
          <span class="font-display text-2xl font-bold tabular-nums leading-none ${valCls}">${escapeHtml(String(value ?? 0))}</span>
          ${unit ? `<span class="text-xs text-slate-500">${escapeHtml(unit)}</span>` : ''}
        </div>
        ${sub ? `<div class="text-[11px] text-slate-400 mt-1.5 truncate">${escapeHtml(sub)}</div>` : ''}
      </div>
      <div class="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${iconCls}">
        <i data-lucide="${escapeHtml(icon)}" class="w-4 h-4"></i>
      </div>
    </${tag}>
  `;
}

export function renderPageHeader({ title, subtitle = '', actionsHtml = '' } = {}) {
  return `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
      <div class="min-w-0">
        <h3 class="font-display text-base font-semibold text-slate-900 truncate">${escapeHtml(title)}</h3>
        ${subtitle ? `<p class="text-xs text-slate-500 mt-0.5">${escapeHtml(subtitle)}</p>` : ''}
      </div>
      ${actionsHtml ? `<div class="flex flex-wrap items-center gap-2 shrink-0">${actionsHtml}</div>` : ''}
    </div>
  `;
}

export function friendlyErrorMessage(err) {
  const raw = typeof err === 'string' ? err : err?.message || 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง';
  if (/Cast to ObjectId failed/i.test(raw)) return 'รหัสข้อมูลไม่ถูกต้อง กรุณารีเฟรชหน้าจอแล้วลองใหม่';
  if (/E11000 duplicate key/i.test(raw)) return 'พบข้อมูลซ้ำในระบบ (เช่น เลขเอกสาร, เลขตัวถัง หรือรหัสสินค้า)';
  if (/validation failed/i.test(raw)) return 'กรุณาตรวจสอบข้อมูลที่กรอกให้ครบถ้วนและถูกต้อง';
  if (/Failed to fetch|NetworkError/i.test(raw)) return 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบอินเทอร์เน็ต';
  return raw;
}

export function showInlineError(inputEl, message) {
  if (!inputEl) return;
  inputEl.classList.add('input-error');
  let errEl = inputEl.parentElement?.querySelector('.bw-inline-error');
  if (!errEl) {
    errEl = document.createElement('p');
    errEl.className = 'bw-inline-error text-xs text-rose-600 mt-1';
    inputEl.insertAdjacentElement('afterend', errEl);
  }
  errEl.textContent = message;
}

export function clearInlineErrors(formEl) {
  if (!formEl) return;
  formEl.querySelectorAll('.input-error').forEach((el) => el.classList.remove('input-error'));
  formEl.querySelectorAll('.bw-inline-error').forEach((el) => el.remove());
}
