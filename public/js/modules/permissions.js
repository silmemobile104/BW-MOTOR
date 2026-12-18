import { api } from '../api.js';
import { escapeHtml } from '../utils/format.js';
import { toast, confirmDialog, refreshIcons } from '../utils/ui.js';

export async function renderPermissions(container, { onPermissionsUpdated }) {
  let meta = null;
  let savedMatrix = {};
  let draftMatrix = {};

  function cloneMatrix(src) {
    const out = {};
    for (const [k, v] of Object.entries(src || {})) {
      out[k] = [...(v || [])];
    }
    return out;
  }

  function countChanges() {
    if (!meta) return 0;
    let diff = 0;
    for (const r of meta.roles) {
      const a = new Set(savedMatrix[r.code] || []);
      const b = new Set(draftMatrix[r.code] || []);
      for (const m of meta.menus) {
        if (a.has(m.id) !== b.has(m.id)) diff += 1;
      }
    }
    return diff;
  }

  function isCellLocked(roleCode, menuId) {
    if (roleCode === 'MANAGEMENT' && (meta.lockedManagementMenus || []).includes(menuId)) {
      return { locked: true, checked: true, title: 'ล็อกสิทธิ์ฝ่ายบริหารไว้เสมอ เพื่อป้องกันการล็อกตัวเองออกจากระบบ' };
    }
    if (roleCode !== 'MANAGEMENT' && (meta.managementOnlyMenus || []).includes(menuId)) {
      return { locked: true, checked: false, title: 'เมนูจัดการสิทธิ์สงวนไว้เฉพาะฝ่ายบริหารเท่านั้น' };
    }
    if (
      !['MANAGEMENT', 'ACCOUNTING'].includes(roleCode) &&
      (meta.financeOnlyMenus || []).includes(menuId)
    ) {
      return { locked: true, checked: false, title: 'เมนูงบการเงินสงวนไว้เฉพาะฝ่ายบริหารและฝ่ายบัญชีเท่านั้น' };
    }
    return { locked: false };
  }

  function render() {
    if (!meta) return;
    const changes = countChanges();
    const sensitiveWarnings = meta.roles
      .filter((r) => r.costRestricted)
      .filter((r) => (draftMatrix[r.code] || []).includes('accounting'))
      .map((r) => r.label);

    // Group menus by section preserving order
    const sections = [];
    for (const m of meta.menus) {
      let grp = sections.find((s) => s.title === m.section);
      if (!grp) {
        grp = { title: m.section, items: [] };
        sections.push(grp);
      }
      grp.items.push(m);
    }

    container.innerHTML = `
      <div class="space-y-4">
        <!-- Top Header & Action Bar -->
        <div class="card p-4 flex flex-wrap items-center justify-between gap-3">
          <div class="space-y-1">
            <div class="font-display font-semibold text-slate-900 text-base flex items-center gap-2">
              <i data-lucide="user-cog" class="w-5 h-5 text-[#1D4ED8]"></i>
              ตารางกำหนดสิทธิ์การเข้าถึงเมนูแต่ละตำแหน่ง (Dynamic Role Permissions)
            </div>
            <p class="text-xs text-slate-500">
              ติ๊กเปิด/ปิดเมนูที่ต้องการให้แต่ละตำแหน่งเข้าถึงได้ แล้วกด <strong>"บันทึกสิทธิ์ทั้งหมด"</strong> ระบบจะบังคับใช้ทันทีทั้งหน้าจอ Sidebar และ API หลังบ้าน
            </p>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" id="btn-perm-reset" class="btn-secondary btn-sm">
              <i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i> คืนค่าเริ่มต้น
            </button>
            ${
              changes > 0
                ? `<button type="button" id="btn-perm-discard" class="btn-secondary btn-sm">ยกเลิกการแก้ไข</button>`
                : ''
            }
            <button type="button" id="btn-perm-save" ${changes === 0 ? 'disabled' : ''} class="btn-primary">
              <i data-lucide="save" class="w-4 h-4"></i>
              บันทึกสิทธิ์ทั้งหมด${changes > 0 ? ` (${changes})` : ''}
            </button>
          </div>
        </div>

        ${
          sensitiveWarnings.length
            ? `
          <div class="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 flex items-start gap-2">
            <i data-lucide="alert-triangle" class="w-4 h-4 text-amber-600 shrink-0 mt-0.5"></i>
            <div><strong>คำเตือนด้านสิทธิ์:</strong> ตำแหน่ง <strong>${escapeHtml(sensitiveWarnings.join(', '))}</strong> ถูกเปิดสิทธิ์เข้าถึงเมนูบัญชี (ระบบหลังบ้านจะยังคงซ่อนต้นทุนซื้อและกำไรสุทธิไว้โดยอัตโนมัติ และจำกัดให้ดูได้เฉพาะใบเสร็จ/ใบกำกับภาษีเท่านั้น)</div>
          </div>
        `
            : ''
        }

        ${
          changes > 0
            ? `
          <div class="rounded-xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900 flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2 font-semibold">
              <i data-lucide="info" class="w-4 h-4 text-[#1D4ED8]"></i>
              มีการแก้ไขสิทธิ์ที่ยังไม่ได้บันทึกจำนวน ${changes} ช่อง — กดปุ่ม "บันทึกสิทธิ์ทั้งหมด" เพื่อให้มีผลทันที
            </div>
            <button type="button" id="btn-perm-save-inline" class="btn-primary btn-sm">บันทึกทันที</button>
          </div>
        `
            : ''
        }

        <!-- Permissions Matrix Table -->
        <div class="card overflow-hidden">
          <div class="overflow-x-auto">
            <table class="data-table">
              <thead>
                <tr>
                  <th class="min-w-[270px]">เมนูในระบบ (เรียงตามแถบเมนูซ้าย)</th>
                  ${meta.roles
                    .map((r) => {
                      const count = (draftMatrix[r.code] || []).length;
                      const maxAllowed =
                        r.code === 'MANAGEMENT'
                          ? meta.menus.length
                          : r.code === 'ACCOUNTING'
                          ? meta.menus.length - (meta.managementOnlyMenus || []).length
                          : meta.menus.length -
                            (meta.managementOnlyMenus || []).length -
                            (meta.financeOnlyMenus || []).length;
                      return `
                    <th class="text-center min-w-[120px] align-top">
                      <div class="font-display font-bold text-slate-900">${escapeHtml(r.label)}</div>
                      <div class="text-[10px] font-mono text-slate-400 mt-0.5">${escapeHtml(r.code)}</div>
                      <div class="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-[#1D4ED8] border border-blue-200 tabular-nums">
                        ${count} / ${maxAllowed} เมนู
                      </div>
                      <div class="mt-1.5 flex items-center justify-center gap-1">
                        <button type="button" data-role-all="${r.code}" class="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium" title="เปิดทุกเมนูที่อนุญาตให้ฝ่ายนี้">เปิดทั้งหมด</button>
                        ${
                          r.code !== 'MANAGEMENT'
                            ? `<button type="button" data-role-none="${r.code}" class="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 hover:bg-rose-100 hover:text-rose-700 text-slate-600 font-medium" title="เหลือเฉพาะแดชบอร์ด">พื้นฐาน</button>`
                            : ''
                        }
                      </div>
                    </th>
                  `;
                    })
                    .join('')}
                </tr>
              </thead>
              <tbody>
                ${sections
                  .map(
                    (sec) => `
                  <tr class="bg-slate-100/80">
                    <td colspan="${meta.roles.length + 1}" class="py-2 px-4 text-xs font-display font-bold text-slate-700 uppercase tracking-wide">
                      ${escapeHtml(sec.title)}
                    </td>
                  </tr>
                  ${sec.items
                    .map(
                      (m) => `
                    <tr class="hover:bg-blue-50/30">
                      <td>
                        <div class="font-semibold text-slate-900 flex items-center gap-1.5">
                          <span>${escapeHtml(m.label)}</span>
                          ${m.managementOnly ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-900 text-white">เฉพาะผู้บริหาร</span>` : ''}
                          ${m.financeOnly ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-700 text-white">ผู้บริหาร/บัญชี</span>` : ''}
                        </div>
                        <div class="text-[11px] text-slate-500 mt-0.5">${escapeHtml(m.description || '')}</div>
                      </td>
                      ${meta.roles
                        .map((r) => {
                          const lock = isCellLocked(r.code, m.id);
                          const isChecked = lock.locked
                            ? lock.checked
                            : (draftMatrix[r.code] || []).includes(m.id);
                          const wasChecked = (savedMatrix[r.code] || []).includes(m.id);
                          const changed = !lock.locked && isChecked !== wasChecked;

                          if (lock.locked) {
                            return `
                            <td class="text-center" title="${escapeHtml(lock.title)}">
                              <span class="inline-flex items-center justify-center w-8 h-8 rounded-lg ${
                                isChecked
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                  : 'bg-slate-100 text-slate-400 border border-slate-200'
                              }">
                                <i data-lucide="lock" class="w-3.5 h-3.5"></i>
                              </span>
                            </td>
                          `;
                          }

                          return `
                          <td class="text-center ${changed ? 'bg-blue-50/70' : ''}">
                            <label class="bw-switch" title="${escapeHtml(r.label)} — ${escapeHtml(m.label)}">
                              <input
                                type="checkbox"
                                data-perm-role="${r.code}"
                                data-perm-menu="${m.id}"
                                ${isChecked ? 'checked' : ''}
                              />
                              <span class="bw-switch-track"></span>
                            </label>
                          </td>
                        `;
                        })
                        .join('')}
                    </tr>
                  `
                    )
                    .join('')}
                `
                  )
                  .join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- Security Policy Info Box -->
        <div class="card p-4 bg-slate-50/80 border-slate-200 text-xs text-slate-600 space-y-1.5">
          <div class="font-display font-semibold text-slate-800 flex items-center gap-1.5">
            <i data-lucide="shield-alert" class="w-4 h-4 text-amber-600"></i>
            นโยบายความปลอดภัยที่ระบบล็อกไว้อัตโนมัติ
          </div>
          <div>• <strong>ป้องกันการล็อกตัวเอง:</strong> ฝ่ายบริหารจะถูกคงสิทธิ์เมนู <em>แดชบอร์ดภาพรวม</em>, <em>ข้อมูลหลัก &amp; ตั้งค่า</em> และ <em>จัดการสิทธิ์เมนู</em> ไว้เสมอ</div>
          <div>• <strong>การปกป้องข้อมูลต้นทุนและกำไร:</strong> ตำแหน่ง <em>ฝ่ายตรวจสอบรถ (INSPECTION)</em>, <em>ฝ่ายสต็อก (INVENTORY)</em>, <em>ฝ่ายขาย (SALES)</em> และ <em>ฝ่ายช่าง (MECHANIC)</em> จะยังคงถูกซ่อนฟิลด์ต้นทุนซื้อและกำไรสุทธิในระดับ API หลังบ้านเสมอ</div>
          <div>• <strong>การมีผลใช้งาน:</strong> เมื่อบันทึกแล้ว พนักงานที่กำลังใช้งานอยู่จะถูกจำกัด/เปิดสิทธิ์ระดับ API ทันที และแถบเมนู Sidebar จะอัปเดตเมื่อรีเฟรชหน้าจอหรือเข้าสู่ระบบใหม่</div>
        </div>
      </div>
    `;

    // Bind cell toggles
    container.querySelectorAll('[data-perm-role]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const role = cb.dataset.permRole;
        const menuId = cb.dataset.permMenu;
        const set = new Set(draftMatrix[role] || []);
        if (cb.checked) set.add(menuId);
        else set.delete(menuId);
        draftMatrix[role] = meta.menus.map((m) => m.id).filter((id) => set.has(id));
        render();
      });
    });

    // Bind per-column bulk actions
    container.querySelectorAll('[data-role-all]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const role = btn.dataset.roleAll;
        draftMatrix[role] = meta.menus
          .filter((m) => {
            if (role !== 'MANAGEMENT' && (meta.managementOnlyMenus || []).includes(m.id)) return false;
            if (!['MANAGEMENT', 'ACCOUNTING'].includes(role) && (meta.financeOnlyMenus || []).includes(m.id)) return false;
            return true;
          })
          .map((m) => m.id);
        render();
      });
    });

    container.querySelectorAll('[data-role-none]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const role = btn.dataset.roleNone;
        draftMatrix[role] = ['dashboard'];
        render();
      });
    });

    async function doSave() {
      const btn = container.querySelector('#btn-perm-save');
      if (btn) btn.disabled = true;
      try {
        const r = await api.put('/api/permissions', { matrix: draftMatrix });
        savedMatrix = cloneMatrix(r.data.matrix);
        draftMatrix = cloneMatrix(r.data.matrix);
        toast(r.message, 'success');
        if (typeof onPermissionsUpdated === 'function') {
          onPermissionsUpdated(r.data.allowedMenus);
        }
        render();
      } catch (err) {
        toast(err.message, 'error');
        if (btn) btn.disabled = false;
      }
    }

    container.querySelector('#btn-perm-save')?.addEventListener('click', doSave);
    container.querySelector('#btn-perm-save-inline')?.addEventListener('click', doSave);

    container.querySelector('#btn-perm-discard')?.addEventListener('click', () => {
      draftMatrix = cloneMatrix(savedMatrix);
      render();
    });

    container.querySelector('#btn-perm-reset')?.addEventListener('click', async () => {
      const ok = await confirmDialog({
        title: 'คืนค่าสิทธิ์เมนูเป็นค่ามาตรฐานเริ่มต้น?',
        message: 'สิทธิ์การเข้าถึงเมนูของทุกตำแหน่ง (ทั้ง 7 ฝ่าย) จะถูกย้อนกลับไปเป็นค่ามาตรฐานเริ่มต้นของระบบ BW MOTOR ทันที',
        confirmText: 'ยืนยันคืนค่าเริ่มต้น',
        tone: 'primary',
      });
      if (!ok) return;
      try {
        const r = await api.post('/api/permissions/reset', {});
        savedMatrix = cloneMatrix(r.data.matrix);
        draftMatrix = cloneMatrix(r.data.matrix);
        toast(r.message, 'success');
        if (typeof onPermissionsUpdated === 'function') {
          onPermissionsUpdated(r.data.allowedMenus);
        }
        render();
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    refreshIcons();
  }

  const res = await api.get('/api/permissions');
  meta = res.data;
  savedMatrix = cloneMatrix(res.data.matrix);
  draftMatrix = cloneMatrix(res.data.matrix);
  render();
}
