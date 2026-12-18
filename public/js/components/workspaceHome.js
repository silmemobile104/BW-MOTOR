import { api } from '../api.js';
import { escapeHtml, ROLE_LABELS, statusBadge } from '../utils/format.js';
import { refreshIcons } from '../utils/ui.js';
import { renderKpiCard, renderEmptyState, renderSkeletonCards } from './uiKit.js';

function getGreeting() {
  const hr = new Date().getHours();
  if (hr < 12) return 'สวัสดีตอนเช้า';
  if (hr < 17) return 'สวัสดีตอนบ่าย';
  return 'สวัสดีตอนเย็น';
}

function getThaiToday() {
  return new Date().toLocaleDateString('th-TH', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

const QUEUE_BADGE_TONE = {
  rose: 'bg-rose-100 text-rose-700',
  amber: 'bg-amber-100 text-amber-700',
  emerald: 'bg-emerald-100 text-emerald-700',
  sky: 'bg-sky-100 text-sky-700',
  slate: 'bg-slate-100 text-slate-600',
};

/**
 * Default landing page ("งานที่ต้องทำวันนี้") tailored to all 7 roles.
 * Loads all KPIs + Action Queues + sidebar badge counts in 1 request.
 */
export async function renderWorkspaceHome(container, { user, navigate, onBadgesUpdated } = {}) {
  container.innerHTML = `
    <div class="space-y-5">
      <div class="card p-5 flex flex-wrap items-center justify-between gap-4">
        <div class="space-y-1.5">
          <div class="skeleton h-6 w-64"></div>
          <div class="skeleton h-4 w-44"></div>
        </div>
        <div class="flex gap-2">
          <div class="skeleton h-9 w-36 rounded-lg"></div>
          <div class="skeleton h-9 w-28 rounded-lg"></div>
        </div>
      </div>
      ${renderSkeletonCards(4)}
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div class="card p-5 space-y-3"><div class="skeleton h-5 w-48"></div><div class="skeleton h-12 w-full"></div><div class="skeleton h-12 w-full"></div></div>
        <div class="card p-5 space-y-3"><div class="skeleton h-5 w-48"></div><div class="skeleton h-12 w-full"></div><div class="skeleton h-12 w-full"></div></div>
      </div>
    </div>
  `;

  const res = await api.get('/api/workspace/my-tasks');
  const data = res.data || {};
  if (typeof onBadgesUpdated === 'function' && data.badges) {
    onBadgesUpdated(data.badges);
  }

  const kpis = data.kpis || [];
  const queues = data.queues || [];
  const quickActions = data.quickActions || [];
  const totalTasks = Number(data.badges?.workspace || 0);

  container.innerHTML = `
    <div class="space-y-5">
      <!-- Greeting Banner -->
      <section class="card p-5 flex flex-wrap items-center justify-between gap-4">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="font-display text-lg font-bold text-slate-900">
              ${escapeHtml(getGreeting())}, ${escapeHtml(user?.fullName || '')}
            </h3>
            <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-[#1D4ED8] border border-blue-200">
              ${escapeHtml(ROLE_LABELS[user?.role] || user?.role || '')}
            </span>
          </div>
          <p class="text-xs text-slate-500 mt-1">
            ${escapeHtml(getThaiToday())} • ${
              totalTasks > 0
                ? `มีงานรอคุณดำเนินการทั้งหมด <strong class="text-slate-800 tabular-nums">${totalTasks}</strong> รายการ`
                : 'วันนี้ไม่มีงานค้างเร่งด่วน เรียบร้อยดี!'
            }
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2 shrink-0">
          ${quickActions
            .map(
              (a, i) => `
            <button type="button" data-qa-idx="${i}"
              class="${a.tone === 'primary' ? 'btn-primary' : 'btn-secondary'} btn-sm">
              <i data-lucide="${escapeHtml(a.icon || 'arrow-right')}" class="w-4 h-4"></i>
              <span>${escapeHtml(a.label)}</span>
            </button>`
            )
            .join('')}
        </div>
      </section>

      <!-- KPI Summary (max 4 cards) -->
      ${
        kpis.length
          ? `<section class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-${Math.min(4, kpis.length)} gap-4">
              ${kpis
                .map((k, i) =>
                  renderKpiCard({
                    label: k.label,
                    value: k.value,
                    unit: k.unit,
                    icon: k.icon,
                    tone: k.tone,
                    attrs: `data-kpi-idx="${i}"`,
                  })
                )
                .join('')}
            </section>`
          : ''
      }

      <!-- Action Queues -->
      <section class="grid grid-cols-1 lg:grid-cols-2 gap-4">
        ${queues
          .map((q, qIdx) => {
            const badgeCls = QUEUE_BADGE_TONE[q.tone] || QUEUE_BADGE_TONE.slate;
            const items = q.items || [];
            return `
              <div class="card flex flex-col overflow-hidden">
                <div class="px-5 py-3.5 border-b border-slate-100 flex items-start justify-between gap-3 bg-slate-50/50">
                  <div class="min-w-0">
                    <div class="flex items-center gap-2">
                      <h4 class="font-display text-sm font-semibold text-slate-900 truncate">${escapeHtml(q.title)}</h4>
                      <span class="inline-flex items-center justify-center min-w-[22px] h-5 px-1.5 rounded-full text-xs font-bold tabular-nums ${badgeCls}">
                        ${escapeHtml(String(q.count ?? items.length))}
                      </span>
                    </div>
                    ${q.subtitle ? `<p class="text-xs text-slate-500 mt-0.5 truncate">${escapeHtml(q.subtitle)}</p>` : ''}
                  </div>
                  ${
                    q.route
                      ? `<button type="button" data-q-all="${qIdx}" class="btn-ghost btn-sm text-xs shrink-0">
                          ดูทั้งหมด <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
                        </button>`
                      : ''
                  }
                </div>
                <div class="flex-1 divide-y divide-slate-100">
                  ${
                    items.length
                      ? items
                          .map(
                            (it, iIdx) => `
                        <div class="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition">
                          <div class="min-w-0 flex-1">
                            <div class="text-sm font-semibold text-slate-800 truncate">${escapeHtml(it.title)}</div>
                            ${it.meta ? `<div class="text-xs text-slate-500 truncate mt-0.5">${escapeHtml(it.meta)}</div>` : ''}
                          </div>
                          <div class="flex items-center gap-2 shrink-0">
                            ${it.status ? statusBadge(it.status) : ''}
                            ${
                              it.vehicleId && !it.route
                                ? `<button type="button" data-veh360="${escapeHtml(it.vehicleId)}" class="btn-secondary btn-sm text-xs">
                                    ${escapeHtml(it.actionLabel || 'ดูข้อมูลรถ')}
                                  </button>`
                                : `<button type="button" data-qi="${qIdx}:${iIdx}" class="btn-secondary btn-sm text-xs">
                                    ${escapeHtml(it.actionLabel || 'ดำเนินการ')}
                                  </button>`
                            }
                          </div>
                        </div>`
                          )
                          .join('')
                      : renderEmptyState({
                          icon: 'check-circle-2',
                          title: 'ไม่มีรายการค้าง',
                          subtitle: 'งานในหมวดนี้ดำเนินการครบเรียบร้อยแล้ว',
                          compact: true,
                        })
                  }
                </div>
              </div>
            `;
          })
          .join('')}
      </section>
    </div>
  `;

  container.querySelectorAll('[data-qa-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const a = quickActions[Number(btn.dataset.qaIdx)];
      if (a && navigate) navigate(a.route, a.routeParams || {});
    });
  });

  container.querySelectorAll('[data-kpi-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = kpis[Number(btn.dataset.kpiIdx)];
      if (k?.route && navigate) navigate(k.route, k.routeParams || {});
    });
  });

  container.querySelectorAll('[data-q-all]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const q = queues[Number(btn.dataset.qAll)];
      if (q?.route && navigate) navigate(q.route, q.routeParams || {});
    });
  });

  container.querySelectorAll('[data-qi]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [qi, ii] = btn.dataset.qi.split(':').map(Number);
      const it = queues[qi]?.items?.[ii];
      if (!it) return;
      if (it.route && navigate) navigate(it.route, it.routeParams || {});
    });
  });

  refreshIcons();
}
