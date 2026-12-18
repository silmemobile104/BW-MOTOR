import { escapeHtml, fmtDate } from '../utils/format.js';

const STEP_STYLES = {
  done: {
    circle: 'bg-emerald-600 text-white border-emerald-600',
    line: 'bg-emerald-500',
    label: 'text-emerald-800 font-semibold',
    icon: 'check',
  },
  active: {
    circle: 'bg-[#1D4ED8] text-white border-[#1D4ED8] ring-4 ring-blue-100',
    line: 'bg-slate-200',
    label: 'text-[#1D4ED8] font-semibold',
    icon: null,
  },
  error: {
    circle: 'bg-rose-600 text-white border-rose-600 ring-4 ring-rose-100',
    line: 'bg-slate-200',
    label: 'text-rose-700 font-semibold',
    icon: 'alert-circle',
  },
  pending: {
    circle: 'bg-white text-slate-400 border-slate-300',
    line: 'bg-slate-200',
    label: 'text-slate-500',
    icon: null,
  },
};

/**
 * 5-step horizontal vehicle lifecycle stepper:
 * 1. อนุมัติซื้อ -> 2. เตรียมรถ & QC -> 3. การเงิน & รับเงิน -> 4. ส่งมอบรถ -> 5. ทะเบียน / โอนเล่ม
 */
export function renderWorkflowStepper(steps = [], { compact = false } = {}) {
  if (!Array.isArray(steps) || !steps.length) return '';
  return `
    <div class="w-full overflow-x-auto pb-1">
      <div class="flex items-start justify-between min-w-[480px]">
        ${steps
          .map((s, idx) => {
            const st = STEP_STYLES[s.state] || STEP_STYLES.pending;
            const isLast = idx === steps.length - 1;
            const nextLine = s.state === 'done' ? 'bg-emerald-500' : 'bg-slate-200';
            return `
              <div class="flex-1 flex flex-col items-center relative px-1">
                ${
                  !isLast
                    ? `<div class="absolute top-3.5 left-1/2 w-full h-0.5 ${nextLine}" aria-hidden="true"></div>`
                    : ''
                }
                <div class="relative z-10 w-7 h-7 rounded-full border-2 flex items-center justify-center text-xs font-bold shrink-0 ${st.circle}">
                  ${
                    st.icon
                      ? `<i data-lucide="${st.icon}" class="w-3.5 h-3.5"></i>`
                      : escapeHtml(String(s.num || idx + 1))
                  }
                </div>
                <div class="mt-2 text-center">
                  <div class="text-xs leading-tight ${st.label}">${escapeHtml(s.label)}</div>
                  ${
                    s.subLabel && !compact
                      ? `<div class="text-[11px] text-slate-400 leading-tight mt-0.5">${escapeHtml(s.subLabel)}</div>`
                      : ''
                  }
                  ${
                    !compact && s.date
                      ? `<div class="text-[10px] text-slate-400 mt-0.5 tabular-nums">${escapeHtml(fmtDate(s.date))}</div>`
                      : ''
                  }
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    </div>
  `;
}

/**
 * Visual Lock Explainer for Hard Lock #3 (Delivery Doc 4):
 * Clearly shows passed/blocked checks and WHO to follow up with.
 */
export function renderLockChecklist({ eligible = false, checks = {}, reasons = [], title = 'เงื่อนไขปล่อยรถ (ใบที่ 4)' } = {}) {
  const rows = [
    {
      ok: Boolean(checks.financePassed && (checks.discountPassed !== false)),
      label: 'ไฟแนนซ์อนุมัติ / ชำระเงินสด (และส่วนลดได้รับอนุมัติ)',
      who: checks.discountPassed === false ? 'ตามฝ่ายบริหาร (ศูนย์อนุมัติส่วนลด)' : 'ตามฝ่ายขายอัปเดตผลไฟแนนซ์',
    },
    {
      ok: Boolean(checks.qcPassed),
      label: 'ผ่านการตรวจ QC (ใบที่ 2 — PDI/เก็บงาน และชุดแต่งพ่วงถ้ามี)',
      who: 'ตามฝ่ายตรวจสอบรถ (QC ใบที่ 2)',
    },
    {
      ok: Boolean(checks.settlementPassed),
      label: 'ฝ่ายบัญชียืนยันรับเงินครบถ้วน (ใบที่ 3)',
      who: 'ตามฝ่ายบัญชีกดยืนยันรับเงินใบที่ 3',
    },
  ];

  const toneWrap = eligible
    ? 'bg-emerald-50/70 border-emerald-200'
    : 'bg-amber-50/80 border-amber-200';
  const toneHead = eligible ? 'text-emerald-800' : 'text-amber-900';

  return `
    <div class="rounded-xl border p-3.5 ${toneWrap}">
      <div class="flex items-center justify-between gap-2 mb-2">
        <div class="flex items-center gap-1.5 text-xs font-semibold ${toneHead}">
          <i data-lucide="${eligible ? 'shield-check' : 'lock'}" class="w-4 h-4 shrink-0"></i>
          <span>${escapeHtml(eligible ? `${title} — ผ่านครบ พร้อมส่งมอบ` : `${title} — ยังไม่ครบเงื่อนไข`)}</span>
        </div>
      </div>
      <ul class="space-y-1.5">
        ${rows
          .map(
            (r) => `
          <li class="flex items-start gap-2 text-xs ${r.ok ? 'text-emerald-800' : 'text-slate-700'}">
            <span class="mt-0.5 w-4 h-4 rounded-full flex items-center justify-center shrink-0 ${
              r.ok ? 'bg-emerald-600 text-white' : 'bg-rose-100 text-rose-700 border border-rose-200'
            }">
              <i data-lucide="${r.ok ? 'check' : 'x'}" class="w-2.5 h-2.5"></i>
            </span>
            <div class="min-w-0 leading-snug">
              <span class="${r.ok ? 'font-medium' : 'font-semibold text-slate-900'}">${escapeHtml(r.label)}</span>
              ${!r.ok ? `<span class="block text-[11px] text-rose-700 mt-0.5">→ ${escapeHtml(r.who)}</span>` : ''}
            </div>
          </li>`
          )
          .join('')}
      </ul>
      ${
        !eligible && Array.isArray(reasons) && reasons.length
          ? `<div class="mt-2.5 pt-2 border-t border-amber-200/70 space-y-0.5">
              ${reasons.map((rs) => `<div class="text-[11px] text-amber-900/90">• ${escapeHtml(rs)}</div>`).join('')}
            </div>`
          : ''
      }
    </div>
  `;
}
