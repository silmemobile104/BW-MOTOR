import { api } from '../api.js';
import {
  escapeHtml,
  fmtInt,
  fmtDate,
  ROLE_LABELS,
  statusBadge,
} from '../utils/format.js';
import {
  toast,
  openModal,
  confirmDialog,
  bindLiveSearch,
  refreshIcons,
} from '../utils/ui.js';

const ROLE_ORDER = ['MANAGEMENT', 'PURCHASING', 'INSPECTION', 'INVENTORY', 'SALES', 'ACCOUNTING'];
const COST_RESTRICTED = new Set(['INSPECTION', 'INVENTORY', 'SALES']);

const ROLE_DESCRIPTIONS = {
  MANAGEMENT: 'เข้าถึงทุกโมดูล, ศูนย์อนุมัติ, จัดการพนักงาน, จัดการสิทธิ์เมนู และดูต้นทุน/กำไรทั้งหมด',
  PURCHASING: 'จัดการคู่ค้า, เปิดใบประเมินรับซื้อมือ 2 (ใบที่ 1), สั่งซื้อรถใหม่/อะไหล่ (PO) และดูต้นทุนซื้อ',
  INSPECTION: 'ตรวจสภาพรถมือ 2 (ใบที่ 1), เตรียมรถ/PDI/QC (ใบที่ 2), QC ศูนย์บริการ (ซ่อนต้นทุนและกำไร)',
  INVENTORY: 'ดูแลคลังรถ VIN, คลังอะไหล่ 3 คลัง, รับของเข้า PO, เบิกอะไหล่และขอปรับสต็อก (ซ่อนต้นทุนและกำไร)',
  SALES: 'งานขาย/จองรถ/คำนวณไฟแนนซ์ (ใบที่ 3), ขายหน้าร้าน POS, ส่งมอบรถ (ใบที่ 4), เปิดใบงานซ่อม (ซ่อนต้นทุนและกำไร)',
  ACCOUNTING: 'ยืนยันรับเงินใบที่ 3, ใบกำกับภาษี VAT 7%, ใบสำคัญจ่าย PV, ลูกหนี้ไฟแนนซ์/เคลม และดูต้นทุน/กำไรรายคัน',
};

const ROLE_BADGE_STYLES = {
  MANAGEMENT: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  PURCHASING: 'bg-amber-50 text-amber-800 border-amber-200',
  INSPECTION: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  INVENTORY: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  SALES: 'bg-blue-50 text-[#1D4ED8] border-blue-200',
  ACCOUNTING: 'bg-purple-50 text-purple-700 border-purple-200',
};

function generateReadablePassword(length = 8) {
  const letters = 'abcdefghjkmnpqrstuvwxyz';
  const digits = '23456789';
  let out = 'bw';
  for (let i = 0; i < length - 4; i++) {
    out += digits[Math.floor(Math.random() * digits.length)];
  }
  for (let i = 0; i < 2; i++) {
    out += letters[Math.floor(Math.random() * letters.length)];
  }
  return out;
}

async function copyText(text, successMsg = 'คัดลอกข้อความเรียบร้อยแล้ว') {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    toast(successMsg);
  } catch {
    toast('ไม่สามารถคัดลอกอัตโนมัติได้ กรุณาคัดลอกด้วยตนเอง', 'warning');
  }
}

export async function renderEmployees(container, { user, navigate }) {
  const isMgmt = user.role === 'MANAGEMENT';
  const state = { search: '', role: '', status: '' };
  let rows = [];
  let reqSeq = 0;

  container.innerHTML = `
    <div class="space-y-4">
      <!-- KPI Summary -->
      <div id="emp-kpi" class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div class="card p-4">
          <div class="text-xs font-medium text-slate-500">พนักงานทั้งหมด</div>
          <div id="emp-kpi-total" class="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">-</div>
        </div>
        <div class="card p-4">
          <div class="text-xs font-medium text-emerald-700">กำลังใช้งาน</div>
          <div id="emp-kpi-active" class="font-display text-2xl font-bold text-emerald-700 mt-1 tabular-nums">-</div>
        </div>
        <div class="card p-4">
          <div class="text-xs font-medium text-rose-700">ระงับการใช้งาน</div>
          <div id="emp-kpi-inactive" class="font-display text-2xl font-bold text-rose-700 mt-1 tabular-nums">-</div>
        </div>
        <div class="card p-4">
          <div class="text-xs font-medium text-slate-500">สรุปรายฝ่าย (คลิกเพื่อกรอง)</div>
          <div id="emp-kpi-roles" class="flex flex-wrap gap-1 mt-1.5"></div>
        </div>
      </div>

      <!-- Filter Bar (Instant Real-Time, No Search Button) -->
      <div class="card p-4 flex flex-wrap items-center justify-between gap-2.5">
        <div class="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <input id="emp-search" type="search" value="" placeholder="ค้นหา Username, ชื่อ-นามสกุล, ชื่อเล่น, รหัสพนักงาน, เบอร์โทร, ตำแหน่ง..." class="input-field w-80 max-w-full" />
          <select id="emp-role" class="input-field w-44">
            <option value="">ทุกฝ่าย (6 ฝ่าย)</option>
            ${ROLE_ORDER.map((r) => `<option value="${r}">${escapeHtml(ROLE_LABELS[r])}</option>`).join('')}
          </select>
          <select id="emp-status" class="input-field w-40">
            <option value="">ทุกสถานะ</option>
            <option value="ACTIVE">กำลังใช้งาน</option>
            <option value="INACTIVE">ระงับใช้งาน</option>
          </select>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${
            isMgmt
              ? `<button type="button" id="btn-go-permissions" class="btn-secondary btn-sm"><i data-lucide="user-cog" class="w-4 h-4"></i> ตั้งค่าสิทธิ์เมนู</button>`
              : ''
          }
          <button type="button" id="btn-add-emp" class="btn-primary">
            <i data-lucide="user-plus" class="w-4 h-4"></i> เพิ่มพนักงานใหม่
          </button>
        </div>
      </div>

      <!-- Table -->
      <div class="card overflow-hidden">
        <div class="px-5 py-3 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
          <div class="font-display text-sm font-semibold text-slate-800">
            รายชื่อบัญชีพนักงานในระบบ (<span id="emp-filtered-count" class="tabular-nums">0</span> คน)
          </div>
          <div class="text-xs text-slate-500">
            พนักงานสามารถเปลี่ยนรหัสผ่านเองได้หลังเข้าสู่ระบบจากปุ่ม "เปลี่ยนรหัสผ่าน" มุมบนขวา
          </div>
        </div>
        <div id="emp-table-wrap" class="overflow-x-auto"></div>
      </div>
    </div>
  `;

  function showCredentialsShareModal({ title, emp, plainPassword }) {
    const loginUrl = window.location.origin;
    const shareText = [
      `ข้อมูลเข้าสู่ระบบ BW MOTOR`,
      `ชื่อพนักงาน: ${emp.fullName}${emp.nickname ? ` (${emp.nickname})` : ''}`,
      `ฝ่าย: ${ROLE_LABELS[emp.role] || emp.role}`,
      `ลิงก์เข้าใช้งาน: ${loginUrl}`,
      `Username: ${emp.username}`,
      `รหัสผ่าน: ${plainPassword}`,
      `(แนะนำให้เปลี่ยนรหัสผ่านใหม่หลังเข้าสู่ระบบครั้งแรก)`,
    ].join('\n');

    openModal({
      title,
      subtitle: 'คัดลอกข้อมูลด้านล่างส่งให้พนักงานเพื่อเข้าใช้งานระบบได้ทันที',
      size: 'sm',
      bodyHtml: `
        <div class="space-y-3 text-sm">
          <div class="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
            <div class="flex items-center justify-between text-xs text-emerald-800">
              <span>ชื่อพนักงาน</span>
              <span class="font-semibold text-slate-900">${escapeHtml(emp.fullName)}</span>
            </div>
            <div class="flex items-center justify-between text-xs text-emerald-800">
              <span>สิทธิ์ฝ่าย</span>
              <span class="font-semibold text-slate-900">${escapeHtml(ROLE_LABELS[emp.role] || emp.role)}</span>
            </div>
            <div class="border-t border-emerald-200/80 pt-2 flex items-center justify-between">
              <span class="text-xs text-emerald-800">Username</span>
              <code class="px-2 py-0.5 rounded bg-white border border-emerald-200 font-mono font-bold text-slate-900">${escapeHtml(emp.username)}</code>
            </div>
            <div class="flex items-center justify-between">
              <span class="text-xs text-emerald-800">รหัสผ่าน</span>
              <code class="px-2 py-0.5 rounded bg-white border border-emerald-200 font-mono font-bold text-[#1D4ED8]">${escapeHtml(plainPassword)}</code>
            </div>
            <div class="flex items-center justify-between text-xs text-emerald-800 pt-1">
              <span>ลิงก์เว็บ</span>
              <span class="font-mono text-[11px] text-slate-700 truncate max-w-[200px]">${escapeHtml(loginUrl)}</span>
            </div>
          </div>
          <p class="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5 leading-relaxed">
            <strong>หมายเหตุความปลอดภัย:</strong> ระบบเข้ารหัสรหัสผ่านทันทีและจะไม่แสดงรหัสผ่านนี้อีกหลังปิดหน้าต่าง (หากลืมสามารถกดปุ่ม "รีเซ็ตรหัส" ได้ทุกเมื่อ)
          </p>
        </div>
      `,
      footerHtml: `
        <button type="button" id="btn-copy-cred" class="btn-primary">
          <i data-lucide="copy" class="w-4 h-4"></i> คัดลอกข้อมูลส่งให้พนักงาน
        </button>
        <button type="button" data-close-modal class="btn-secondary">ปิด</button>
      `,
      onMount(ov) {
        ov.querySelector('#btn-copy-cred')?.addEventListener('click', () => {
          copyText(shareText, 'คัดลอกข้อมูลเข้าสู่ระบบแล้ว — นำไปวางส่งใน LINE ได้ทันที');
        });
      },
    });
  }

  function openEmployeeModal(emp = null) {
    const isEdit = Boolean(emp);
    const isSelf = isEdit && String(emp._id) === String(user._id);
    const availableRoles = isMgmt ? ROLE_ORDER : ROLE_ORDER.filter((r) => r !== 'MANAGEMENT');
    const selectedRole = emp?.role || 'SALES';

    openModal({
      title: isEdit ? `แก้ไขข้อมูลพนักงาน — ${emp.fullName}` : 'เพิ่มบัญชีพนักงานใหม่',
      subtitle: isEdit
        ? `ชื่อผู้ใช้ (Username): @${emp.username}`
        : 'สร้างบัญชีผู้ใช้จริงสำหรับพนักงานเข้าสู่ระบบตามสิทธิ์ฝ่ายที่กำหนด',
      size: 'md',
      bodyHtml: `
        <form id="emp-form" class="space-y-4 text-sm">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="form-label">รหัสพนักงาน</label>
              <input name="employeeCode" value="${escapeHtml(emp?.employeeCode || '')}" placeholder="เช่น EMP-007 (ไม่บังคับ)" class="input-field uppercase tabular-nums" />
            </div>
            <div>
              <label class="form-label">ชื่อผู้ใช้ (Username) *</label>
              <input name="username" required ${isEdit ? 'readonly' : ''} value="${escapeHtml(emp?.username || '')}" placeholder="เช่น somchai.s หรือ sales2" pattern="[a-z0-9._-]{3,40}" class="input-field font-mono lowercase ${isEdit ? 'bg-slate-100 text-slate-500 cursor-not-allowed' : ''}" />
              ${!isEdit ? `<div class="text-[11px] text-slate-400 mt-0.5">ภาษาอังกฤษพิมพ์เล็ก ตัวเลข และ . _ - (3–40 ตัวอักษร)</div>` : ''}
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="form-label">ชื่อ-นามสกุล *</label>
              <input name="fullName" required value="${escapeHtml(emp?.fullName || '')}" placeholder="เช่น นายสมชาย ใจดี" class="input-field" />
            </div>
            <div>
              <label class="form-label">ชื่อเล่น</label>
              <input name="nickname" value="${escapeHtml(emp?.nickname || '')}" placeholder="เช่น ชาย" class="input-field" />
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="form-label">เบอร์โทรศัพท์</label>
              <input name="phone" value="${escapeHtml(emp?.phone || '')}" placeholder="เช่น 081-234-5678" class="input-field tabular-nums" />
            </div>
            <div>
              <label class="form-label">ตำแหน่งงาน</label>
              <input name="position" value="${escapeHtml(emp?.position || '')}" placeholder="เช่น พนักงานขาย, ช่างซ่อมบำรุง, ธุรการบัญชี" class="input-field" />
            </div>
          </div>

          <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
            <label class="form-label mb-0">สิทธิ์ฝ่าย (Role) *</label>
            <select id="emp-form-role" name="role" ${isSelf ? 'disabled' : ''} class="input-field ${isSelf ? 'bg-slate-100 cursor-not-allowed' : ''}">
              ${availableRoles
                .map(
                  (r) =>
                    `<option value="${r}" ${selectedRole === r ? 'selected' : ''}>${escapeHtml(ROLE_LABELS[r])} (${r})</option>`
                )
                .join('')}
            </select>
            ${isSelf ? `<input type="hidden" name="role" value="${escapeHtml(emp.role)}" />` : ''}
            <div id="emp-role-desc" class="text-xs text-slate-600 leading-relaxed">
              ${escapeHtml(ROLE_DESCRIPTIONS[selectedRole] || '')}
            </div>
            ${
              isSelf
                ? `<div class="text-[11px] text-amber-700 font-medium">ไม่สามารถเปลี่ยนสิทธิ์ฝ่ายของบัญชีตนเองได้</div>`
                : ''
            }
          </div>

          ${
            !isEdit
              ? `
            <div class="p-3.5 rounded-xl bg-blue-50/60 border border-blue-200 space-y-3">
              <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-slate-800">กำหนดรหัสผ่านสำหรับเข้าสู่ระบบ</span>
                <button type="button" id="btn-gen-pw" class="text-xs font-semibold text-[#1D4ED8] hover:underline inline-flex items-center gap-1">
                  <i data-lucide="wand-2" class="w-3.5 h-3.5"></i> สุ่มรหัสผ่านให้อัตโนมัติ
                </button>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label class="form-label">รหัสผ่าน (อย่างน้อย 6 ตัว) *</label>
                  <div class="relative">
                    <input id="emp-pw" type="password" name="password" required minlength="6" autocomplete="new-password" placeholder="อย่างน้อย 6 ตัวอักษร" class="input-field pr-9 font-mono" />
                    <button type="button" data-toggle-pw="emp-pw" class="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700">
                      <i data-lucide="eye" class="w-4 h-4"></i>
                    </button>
                  </div>
                </div>
                <div>
                  <label class="form-label">ยืนยันรหัสผ่าน *</label>
                  <input id="emp-pw-confirm" type="password" name="confirmPassword" required minlength="6" autocomplete="new-password" placeholder="พิมพ์รหัสผ่านอีกครั้ง" class="input-field font-mono" />
                </div>
              </div>
            </div>
          `
              : ''
          }

          <div>
            <label class="form-label">หมายเหตุ</label>
            <input name="note" value="${escapeHtml(emp?.note || '')}" placeholder="บันทึกเพิ่มเติม เช่น วันที่เริ่มงาน / สาขาที่ดูแล" class="input-field" />
          </div>

          ${
            isEdit
              ? `
            <label class="inline-flex items-center gap-2 text-sm font-medium ${isSelf ? 'text-slate-400 cursor-not-allowed' : 'text-slate-800 cursor-pointer'}">
              <input type="checkbox" name="isActive" ${emp.isActive ? 'checked' : ''} ${isSelf ? 'disabled' : ''} class="rounded border-slate-300" />
              เปิดใช้งานบัญชีนี้ (หากเอาเครื่องหมายออก พนักงานจะไม่สามารถเข้าสู่ระบบได้)
            </label>
          `
              : ''
          }
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="emp-form" class="btn-primary">
          <i data-lucide="save" class="w-4 h-4"></i> ${isEdit ? 'บันทึกการแก้ไข' : 'สร้างบัญชีพนักงาน'}
        </button>
      `,
      onMount(ov, close) {
        const form = ov.querySelector('#emp-form');
        const roleSelect = ov.querySelector('#emp-form-role');
        const roleDesc = ov.querySelector('#emp-role-desc');

        roleSelect?.addEventListener('change', (e) => {
          roleDesc.textContent = ROLE_DESCRIPTIONS[e.target.value] || '';
        });

        const usernameInput = form.querySelector('input[name="username"]');
        if (usernameInput && !isEdit) {
          usernameInput.addEventListener('input', () => {
            const clean = usernameInput.value.toLowerCase().replace(/[^a-z0-9._-]/g, '');
            if (usernameInput.value !== clean) usernameInput.value = clean;
          });
        }

        ov.querySelector('#btn-gen-pw')?.addEventListener('click', () => {
          const pw = generateReadablePassword(8);
          const pwEl = ov.querySelector('#emp-pw');
          const cfEl = ov.querySelector('#emp-pw-confirm');
          pwEl.type = 'text';
          cfEl.type = 'text';
          pwEl.value = pw;
          cfEl.value = pw;
          toast('สุ่มรหัสผ่านเรียบร้อยแล้ว', 'info');
        });

        ov.querySelectorAll('[data-toggle-pw]').forEach((btn) => {
          btn.onclick = () => {
            const input = ov.querySelector(`#${btn.dataset.togglePw}`);
            const confirmInput = ov.querySelector('#emp-pw-confirm');
            if (!input) return;
            const nextType = input.type === 'password' ? 'text' : 'password';
            input.type = nextType;
            if (confirmInput) confirmInput.type = nextType;
          };
        });

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(form);
          const payload = {
            employeeCode: String(fd.get('employeeCode') || '').trim().toUpperCase(),
            fullName: String(fd.get('fullName') || '').trim(),
            nickname: String(fd.get('nickname') || '').trim(),
            phone: String(fd.get('phone') || '').trim(),
            position: String(fd.get('position') || '').trim(),
            role: fd.get('role') || emp?.role,
            note: String(fd.get('note') || '').trim(),
          };

          if (!isEdit) {
            const password = String(fd.get('password') || '');
            const confirmPassword = String(fd.get('confirmPassword') || '');
            if (password.length < 6) {
              toast('กรุณากำหนดรหัสผ่านอย่างน้อย 6 ตัวอักษร', 'error');
              return;
            }
            if (password !== confirmPassword) {
              toast('รหัสผ่านและยืนยันรหัสผ่านไม่ตรงกัน', 'error');
              return;
            }
            payload.username = String(fd.get('username') || '').trim().toLowerCase();
            payload.password = password;
            payload.isActive = true;
          } else if (!isSelf) {
            payload.isActive = form.querySelector('input[name="isActive"]')?.checked ?? true;
          }

          try {
            if (isEdit) {
              const r = await api.put(`/api/users/${emp._id}`, payload);
              toast(r.message);
              close();
              await load();
            } else {
              const r = await api.post('/api/users', payload);
              toast(r.message);
              close();
              await load();
              showCredentialsShareModal({
                title: 'สร้างบัญชีพนักงานสำเร็จ',
                emp: r.data,
                plainPassword: payload.password,
              });
            }
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  }

  function openResetPasswordModal(emp) {
    openModal({
      title: `รีเซ็ตรหัสผ่าน — ${emp.fullName}`,
      subtitle: `Username: @${emp.username} (${ROLE_LABELS[emp.role] || emp.role})`,
      size: 'sm',
      bodyHtml: `
        <form id="reset-pw-form" class="space-y-3 text-sm">
          <div class="flex items-center justify-between">
            <span class="text-xs text-slate-600">กำหนดรหัสผ่านใหม่ให้พนักงานเข้าใช้งาน</span>
            <button type="button" id="btn-gen-reset-pw" class="text-xs font-semibold text-[#1D4ED8] hover:underline inline-flex items-center gap-1">
              <i data-lucide="wand-2" class="w-3.5 h-3.5"></i> สุ่มรหัส
            </button>
          </div>
          <div>
            <label class="form-label">รหัสผ่านใหม่ (อย่างน้อย 6 ตัว) *</label>
            <div class="relative">
              <input id="reset-pw-1" type="password" name="newPassword" required minlength="6" autocomplete="new-password" class="input-field pr-9 font-mono" />
              <button type="button" id="btn-toggle-reset-pw" class="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700">
                <i data-lucide="eye" class="w-4 h-4"></i>
              </button>
            </div>
          </div>
          <div>
            <label class="form-label">ยืนยันรหัสผ่านใหม่ *</label>
            <input id="reset-pw-2" type="password" name="confirmPassword" required minlength="6" autocomplete="new-password" class="input-field font-mono" />
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="reset-pw-form" class="btn-primary">
          <i data-lucide="key-round" class="w-4 h-4"></i> บันทึกรหัสผ่านใหม่
        </button>
      `,
      onMount(ov, close) {
        const pw1 = ov.querySelector('#reset-pw-1');
        const pw2 = ov.querySelector('#reset-pw-2');

        ov.querySelector('#btn-gen-reset-pw')?.addEventListener('click', () => {
          const pw = generateReadablePassword(8);
          pw1.type = 'text';
          pw2.type = 'text';
          pw1.value = pw;
          pw2.value = pw;
        });

        ov.querySelector('#btn-toggle-reset-pw')?.addEventListener('click', () => {
          const next = pw1.type === 'password' ? 'text' : 'password';
          pw1.type = next;
          pw2.type = next;
        });

        ov.querySelector('#reset-pw-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const newPassword = pw1.value;
          const confirmPassword = pw2.value;
          if (newPassword.length < 6) {
            toast('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร', 'error');
            return;
          }
          if (newPassword !== confirmPassword) {
            toast('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน', 'error');
            return;
          }
          try {
            const r = await api.put(`/api/users/${emp._id}`, { newPassword });
            toast(r.message);
            close();
            showCredentialsShareModal({
              title: 'รีเซ็ตรหัสผ่านสำเร็จ',
              emp,
              plainPassword: newPassword,
            });
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  }

  async function toggleEmployeeStatus(emp) {
    const nextActive = !emp.isActive;
    const ok = await confirmDialog({
      title: nextActive ? 'เปิดใช้งานบัญชีพนักงาน' : 'ระงับการใช้งานบัญชีพนักงาน',
      message: nextActive
        ? `ยืนยันเปิดใช้งานบัญชีของ "${emp.fullName}" (@${emp.username}) เพื่อให้สามารถเข้าสู่ระบบได้อีกครั้ง?`
        : `ยืนยันระงับบัญชีของ "${emp.fullName}" (@${emp.username})?\nพนักงานคนนี้จะไม่สามารถเข้าสู่ระบบได้ทันที แต่ประวัติการทำงานเดิมทั้งหมดจะยังคงอยู่`,
      confirmText: nextActive ? 'เปิดใช้งาน' : 'ระงับบัญชี',
      tone: nextActive ? 'emerald' : 'rose',
    });
    if (!ok) return;

    try {
      const r = await api.put(`/api/users/${emp._id}`, { isActive: nextActive });
      toast(r.message);
      await load();
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function load() {
    const seq = ++reqSeq;
    const res = await api.get('/api/users', {
      search: state.search,
      role: state.role,
      status: state.status,
    });
    if (seq !== reqSeq) return;

    rows = res.data || [];
    const summary = res.summary || { total: rows.length, active: 0, inactive: 0, byRole: {} };

    container.querySelector('#emp-kpi-total').textContent = fmtInt(summary.total);
    container.querySelector('#emp-kpi-active').textContent = fmtInt(summary.active);
    container.querySelector('#emp-kpi-inactive').textContent = fmtInt(summary.inactive);
    container.querySelector('#emp-filtered-count').textContent = fmtInt(rows.length);

    const rolePills = container.querySelector('#emp-kpi-roles');
    rolePills.innerHTML = ROLE_ORDER.map((r) => {
      const count = summary.byRole?.[r] || 0;
      const isSelected = state.role === r;
      return `
        <button type="button" data-quick-role="${r}" class="px-2 py-0.5 rounded-full text-[11px] font-semibold border transition ${
          isSelected
            ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
            : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#1D4ED8]'
        }">
          ${escapeHtml(ROLE_LABELS[r].replace('ฝ่าย', ''))} <span class="tabular-nums">${count}</span>
        </button>
      `;
    }).join('');

    rolePills.querySelectorAll('[data-quick-role]').forEach((btn) => {
      btn.onclick = () => {
        const clicked = btn.dataset.quickRole;
        state.role = state.role === clicked ? '' : clicked;
        const sel = container.querySelector('#emp-role');
        if (sel) sel.value = state.role;
        load();
      };
    });

    const tableWrap = container.querySelector('#emp-table-wrap');
    tableWrap.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>พนักงาน / ตำแหน่ง</th>
            <th>Username</th>
            <th>สิทธิ์ฝ่าย (Role)</th>
            <th>เบอร์โทร</th>
            <th>เข้าใช้งานล่าสุด</th>
            <th>สถานะ</th>
            <th class="text-right">จัดการ</th>
          </tr>
        </thead>
        <tbody>
          ${
            rows.length
              ? rows
                  .map((emp) => {
                    const isSelf = String(emp._id) === String(user._id);
                    const lockedForNonMgmt = !isMgmt && emp.role === 'MANAGEMENT';
                    const badgeStyle =
                      ROLE_BADGE_STYLES[emp.role] || 'bg-slate-100 text-slate-700 border-slate-200';
                    const isCostHidden = COST_RESTRICTED.has(emp.role);

                    return `
                      <tr class="${emp.isActive ? '' : 'bg-slate-50/70 opacity-75'}">
                        <td>
                          <div class="flex flex-wrap items-center gap-1.5">
                            ${
                              emp.employeeCode
                                ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-mono font-bold bg-slate-100 text-slate-700 border border-slate-200">${escapeHtml(emp.employeeCode)}</span>`
                                : ''
                            }
                            <span class="font-semibold text-slate-900">${escapeHtml(emp.fullName)}</span>
                            ${
                              emp.nickname
                                ? `<span class="text-xs text-slate-500">(${escapeHtml(emp.nickname)})</span>`
                                : ''
                            }
                            ${
                              isSelf
                                ? `<span class="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">บัญชีของคุณ</span>`
                                : ''
                            }
                          </div>
                          ${
                            emp.position || emp.note
                              ? `<div class="text-xs text-slate-500 mt-0.5">${escapeHtml([emp.position, emp.note].filter(Boolean).join(' • '))}</div>`
                              : ''
                          }
                        </td>
                        <td class="whitespace-nowrap">
                          <div class="inline-flex items-center gap-1.5">
                            <code class="font-mono text-xs font-semibold text-slate-800 bg-slate-100 px-2 py-0.5 rounded">${escapeHtml(emp.username)}</code>
                            <button type="button" data-copy-user="${escapeHtml(emp.username)}" title="คัดลอก Username" class="p-1 rounded text-slate-400 hover:text-[#1D4ED8] hover:bg-blue-50 transition">
                              <i data-lucide="copy" class="w-3.5 h-3.5"></i>
                            </button>
                          </div>
                        </td>
                        <td class="whitespace-nowrap">
                          <div class="flex flex-col items-start gap-1">
                            <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold border ${badgeStyle}">${escapeHtml(ROLE_LABELS[emp.role] || emp.role)}</span>
                            ${
                              isCostHidden
                                ? `<span class="text-[10px] text-slate-400">ซ่อนต้นทุน/กำไรอัตโนมัติ</span>`
                                : ''
                            }
                          </div>
                        </td>
                        <td class="text-xs tabular-nums whitespace-nowrap text-slate-700">${escapeHtml(emp.phone || '-')}</td>
                        <td class="text-xs tabular-nums whitespace-nowrap text-slate-500">
                          ${emp.lastLoginAt ? fmtDate(emp.lastLoginAt, true) : '<span class="text-slate-400">ยังไม่เคยเข้าใช้งาน</span>'}
                        </td>
                        <td class="whitespace-nowrap">
                          ${emp.isActive ? statusBadge('APPROVED', 'ใช้งานอยู่') : statusBadge('REJECTED', 'ระงับใช้งาน')}
                        </td>
                        <td class="text-right whitespace-nowrap">
                          ${
                            lockedForNonMgmt
                              ? `<span class="text-xs text-slate-400">เฉพาะฝ่ายบริหาร</span>`
                              : `
                            <div class="inline-flex items-center gap-1">
                              <button type="button" data-edit-emp="${emp._id}" class="btn-secondary btn-sm">แก้ไข</button>
                              <button type="button" data-reset-pw="${emp._id}" class="btn-secondary btn-sm" title="รีเซ็ตรหัสผ่าน">
                                <i data-lucide="key-round" class="w-3.5 h-3.5"></i> รีเซ็ตรหัส
                              </button>
                              ${
                                isSelf
                                  ? ''
                                  : `<button type="button" data-toggle-emp="${emp._id}" class="${
                                      emp.isActive ? 'btn-secondary text-rose-700 hover:bg-rose-50' : 'btn-emerald'
                                    } btn-sm">${emp.isActive ? 'ระงับ' : 'เปิดใช้'}</button>`
                              }
                            </div>
                          `
                          }
                        </td>
                      </tr>
                    `;
                  })
                  .join('')
              : `<tr><td colspan="7" class="text-center py-10 text-slate-400">ไม่พบข้อมูลพนักงานตามเงื่อนไขที่เลือก</td></tr>`
          }
        </tbody>
      </table>
    `;

    tableWrap.querySelectorAll('[data-copy-user]').forEach((btn) => {
      btn.onclick = () => copyText(btn.dataset.copyUser, `คัดลอก Username "${btn.dataset.copyUser}" แล้ว`);
    });
    tableWrap.querySelectorAll('[data-edit-emp]').forEach((btn) => {
      btn.onclick = () => {
        const emp = rows.find((x) => x._id === btn.dataset.editEmp);
        if (emp) openEmployeeModal(emp);
      };
    });
    tableWrap.querySelectorAll('[data-reset-pw]').forEach((btn) => {
      btn.onclick = () => {
        const emp = rows.find((x) => x._id === btn.dataset.resetPw);
        if (emp) openResetPasswordModal(emp);
      };
    });
    tableWrap.querySelectorAll('[data-toggle-emp]').forEach((btn) => {
      btn.onclick = () => {
        const emp = rows.find((x) => x._id === btn.dataset.toggleEmp);
        if (emp) toggleEmployeeStatus(emp);
      };
    });

    refreshIcons();
  }

  bindLiveSearch(container.querySelector('#emp-search'), (val) => {
    state.search = val;
    load();
  });
  container.querySelector('#emp-role').addEventListener('change', (e) => {
    state.role = e.target.value;
    load();
  });
  container.querySelector('#emp-status').addEventListener('change', (e) => {
    state.status = e.target.value;
    load();
  });
  container.querySelector('#btn-add-emp').addEventListener('click', () => openEmployeeModal(null));
  container.querySelector('#btn-go-permissions')?.addEventListener('click', () => navigate('permissions'));

  refreshIcons();
  await load();
}
