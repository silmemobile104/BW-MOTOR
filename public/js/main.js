import { api } from './api.js';
import { ROLE_LABELS, escapeHtml } from './utils/format.js';
import { toast, openModal, refreshIcons, loadingState } from './utils/ui.js';

import { renderDashboard } from './modules/dashboard.js';
import { renderApprovals } from './modules/approvals.js';
import { renderPurchasing } from './modules/purchasing.js';
import { renderInspection } from './modules/inspection.js';
import { renderVehicles } from './modules/vehicles.js';
import { renderInventory } from './modules/inventory.js';
import { renderSales } from './modules/sales.js';
import { renderPos } from './modules/pos.js';
import { renderDeliveries } from './modules/deliveries.js';
import { renderServiceJobs } from './modules/serviceJobs.js';
import { renderPartRequisitions } from './modules/partRequisitions.js';
import { renderMembers } from './modules/members.js';
import { renderAccounting } from './modules/accounting.js';
import { renderMasters } from './modules/masters.js';
import { renderEmployees } from './modules/employees.js';
import { renderPermissions } from './modules/permissions.js';
import { renderAuditLogs } from './modules/auditLogs.js';

const ALL = ['MANAGEMENT', 'PURCHASING', 'INSPECTION', 'INVENTORY', 'SALES', 'ACCOUNTING', 'MECHANIC'];

const MENU_CONFIG = [
  {
    section: 'ภาพรวมและการอนุมัติ',
    items: [
      {
        id: 'dashboard',
        label: 'แดชบอร์ดภาพรวม',
        subtitle: 'สรุปสถานะรถ สต็อก งานบริการ และตัวเลขสำคัญของโชว์รูม',
        icon: 'layout-dashboard',
        roles: ALL,
        render: renderDashboard,
      },
      {
        id: 'approvals',
        label: 'ศูนย์อนุมัติ (Approval)',
        subtitle: 'อนุมัติราคารับซื้อมือ 2, ใบสั่งซื้อ PO, ส่วนลดพิเศษ, ปรับสต็อก และ VOID เอกสาร',
        icon: 'shield-check',
        roles: ['MANAGEMENT'],
        render: renderApprovals,
      },
    ],
  },
  {
    section: 'กระบวนการรถเข้าและสต็อก',
    items: [
      {
        id: 'purchasing',
        label: 'จัดซื้อ & ประเมิน (ใบที่ 1)',
        subtitle: 'ใบประเมินรับซื้อมือ 2, ใบสั่งซื้อรถใหม่ (PO) และใบสั่งซื้ออะไหล่/ชุดแต่ง',
        icon: 'shopping-bag',
        roles: ['MANAGEMENT', 'PURCHASING', 'SALES', 'INVENTORY'],
        render: renderPurchasing,
      },
      {
        id: 'inspection',
        label: 'ตรวจสภาพ & QC (ใบที่ 2)',
        subtitle: 'ตรวจสภาพรถมือ 2 (ใบที่ 1) และตรวจรับเตรียมรถ PDI / เก็บงาน / QC ชุดแต่ง (ใบที่ 2)',
        icon: 'clipboard-check',
        roles: ['MANAGEMENT', 'INSPECTION', 'INVENTORY', 'ACCOUNTING', 'PURCHASING', 'MECHANIC'],
        render: renderInspection,
      },
      {
        id: 'vehicles',
        label: 'คลังรถรายคัน (VIN)',
        subtitle: 'จัดการสต็อกรถ Honda & Yamaha, สถานะเล่มเขียว/จดทะเบียน/พ.ร.บ. และรถค้างสต็อก',
        icon: 'bike',
        roles: ['MANAGEMENT', 'PURCHASING', 'INSPECTION', 'INVENTORY', 'SALES', 'ACCOUNTING'],
        render: renderVehicles,
      },
      {
        id: 'inventory',
        label: 'คลังอะไหล่ & ชุดแต่ง',
        subtitle: 'บริหารสต็อก 3 คลัง (พร้อมขาย / เคลม / ชำรุด), รับของเข้า PO และขอปรับยอดสต็อก',
        icon: 'boxes',
        roles: ['MANAGEMENT', 'INVENTORY', 'PURCHASING', 'SALES', 'INSPECTION'],
        render: renderInventory,
      },
    ],
  },
  {
    section: 'การขาย ส่งมอบ และศูนย์บริการ',
    items: [
      {
        id: 'sales',
        label: 'งานขาย & ไฟแนนซ์ (ใบที่ 3)',
        subtitle: 'จองรถ คำนวณผ่อนไฟแนนซ์ภายนอกพร้อมบวกชุดแต่งพ่วงยอดจัด และติดตามผลไฟแนนซ์',
        icon: 'badge-dollar-sign',
        roles: ['MANAGEMENT', 'SALES', 'ACCOUNTING'],
        render: renderSales,
      },
      {
        id: 'pos',
        label: 'ขายหน้าร้าน (POS)',
        subtitle: 'ขายอะไหล่ ชุดแต่ง และผลิตภัณฑ์ดูแลรถหน้าร้าน ตัดสต็อกพร้อมออกใบเสร็จ A4',
        icon: 'shopping-cart',
        roles: ['MANAGEMENT', 'SALES', 'ACCOUNTING'],
        render: renderPos,
      },
      {
        id: 'deliveries',
        label: 'ส่งมอบรถ (ใบที่ 4)',
        subtitle: 'ตรวจสอบ 3 เงื่อนไขล็อกก่อนปล่อยรถ ยืนยันส่งมอบ และสร้างลูกหนี้ไฟแนนซ์อัตโนมัติ',
        icon: 'key',
        roles: ['MANAGEMENT', 'SALES', 'INSPECTION', 'ACCOUNTING'],
        render: renderDeliveries,
      },
      {
        id: 'service-jobs',
        label: 'ศูนย์บริการ & ใบงานช่าง',
        subtitle: 'เปิดใบงานช่างอ่านบัตรลูกค้า เลือกรายการบริการพร้อมราคา ออกใบเบิกอะไหล่ ตรวจ QC และออกบิล',
        icon: 'wrench',
        roles: ['MANAGEMENT', 'MECHANIC', 'SALES', 'INSPECTION', 'INVENTORY', 'ACCOUNTING'],
        render: renderServiceJobs,
      },
      {
        id: 'part-requisitions',
        label: 'ใบเบิกอะไหล่ (ช่าง / สต็อก)',
        subtitle: 'ฝ่ายช่างออกใบเบิกอะไหล่ (REQ) เพื่อให้ฝ่ายสต็อกอนุมัติจ่ายและตัดสต็อกเข้าใบงาน/ใบเตรียมรถ',
        icon: 'clipboard-list',
        roles: ['MANAGEMENT', 'MECHANIC', 'INVENTORY', 'INSPECTION', 'ACCOUNTING'],
        render: renderPartRequisitions,
      },
      {
        id: 'members',
        label: 'สมาชิก',
        subtitle: 'ฐานข้อมูลสมาชิก / ลูกค้า บุคคลธรรมดาและนิติบุคคล พร้อมอ่านบัตรประชาชนอัตโนมัติ',
        icon: 'contact',
        roles: ['MANAGEMENT', 'SALES', 'ACCOUNTING', 'MECHANIC'],
        render: renderMembers,
      },
    ],
  },
  {
    section: 'บัญชีและการตั้งค่าระบบ',
    items: [
      {
        id: 'accounting',
        label: 'บัญชี & ภาษี (VAT / AR / AP)',
        subtitle: 'ยืนยันรับเงินใบที่ 3, ใบกำกับภาษี VAT 7%, ใบสำคัญจ่าย PV, ลูกหนี้ไฟแนนซ์ และกำไรรายคัน',
        icon: 'calculator',
        roles: ['MANAGEMENT', 'ACCOUNTING'],
        render: renderAccounting,
      },
      {
        id: 'masters',
        label: 'ข้อมูลหลัก & ตั้งค่า',
        subtitle: 'รุ่นรถ, ไฟแนนซ์, คู่ค้า และตั้งค่าร้าน / สถานะ Google Drive',
        icon: 'database',
        roles: ['MANAGEMENT', 'PURCHASING', 'SALES', 'ACCOUNTING'],
        render: renderMasters,
      },
      {
        id: 'employees',
        label: 'จัดการพนักงาน',
        subtitle: 'สร้างบัญชีพนักงาน กำหนดฝ่าย รีเซ็ตรหัสผ่าน และเปิด-ระงับการใช้งานระบบ',
        icon: 'users',
        roles: ['MANAGEMENT'],
        render: renderEmployees,
      },
      {
        id: 'permissions',
        label: 'จัดการสิทธิ์เมนู (RBAC)',
        subtitle: 'กำหนดสิทธิ์การเข้าถึงเมนูของแต่ละตำแหน่ง/ฝ่ายแบบเรียลไทม์ (เฉพาะฝ่ายบริหาร)',
        icon: 'user-cog',
        roles: ['MANAGEMENT'],
        render: renderPermissions,
      },
      {
        id: 'audit-logs',
        label: 'ประวัติระบบ (Audit Log)',
        subtitle: 'บันทึกการสร้าง แก้ไข อนุมัติ และยกเลิกเอกสารสำคัญทั้งหมดในระบบ',
        icon: 'history',
        roles: ['MANAGEMENT', 'ACCOUNTING'],
        render: renderAuditLogs,
      },
    ],
  },
];

export const appState = {
  user: null,
  allowedMenus: [],
  shopProfile: null,
  driveStatus: null,
  currentRoute: 'dashboard',
};

const flatMenu = MENU_CONFIG.flatMap((s) => s.items);

export function canSeeCosts() {
  return appState.user && !['INSPECTION', 'INVENTORY', 'SALES', 'MECHANIC'].includes(appState.user.role);
}

export function hasMenuAccess(menuId) {
  if (!appState.user) return false;
  if (Array.isArray(appState.allowedMenus) && appState.allowedMenus.length > 0) {
    return appState.allowedMenus.includes(menuId);
  }
  if (Array.isArray(appState.allowedMenus) && appState.allowedMenus.length === 0 && appState._permissionsLoaded) {
    return false;
  }
  const target = flatMenu.find((m) => m.id === menuId);
  return Boolean(target && target.roles.includes(appState.user.role));
}

export function navigate(routeId) {
  const target = flatMenu.find((m) => m.id === routeId);
  if (!target || !hasMenuAccess(routeId)) {
    const firstAllowed = flatMenu.find((m) => hasMenuAccess(m.id));
    routeId = firstAllowed ? firstAllowed.id : '__no_access__';
  }
  appState.currentRoute = routeId;
  if (routeId !== '__no_access__' && window.location.hash !== `#${routeId}`) {
    window.location.hash = `#${routeId}`;
  }
  renderActiveRoute();
}

function renderSidebar() {
  const nav = document.getElementById('sidebar-nav');

  let html = '';
  for (const group of MENU_CONFIG) {
    const visibleItems = group.items.filter((i) => hasMenuAccess(i.id));
    if (!visibleItems.length) continue;
    html += `<div class="nav-section-title">${escapeHtml(group.section)}</div>`;
    for (const item of visibleItems) {
      const isActive = appState.currentRoute === item.id;
      html += `
        <button type="button" data-route="${item.id}" class="nav-item ${isActive ? 'active' : ''}">
          <i data-lucide="${item.icon}" class="w-4 h-4 shrink-0"></i>
          <span class="truncate">${escapeHtml(item.label)}</span>
        </button>
      `;
    }
  }
  nav.innerHTML = html || `<div class="px-3 py-4 text-xs text-slate-400">ยังไม่มีเมนูที่เปิดสิทธิ์</div>`;

  nav.querySelectorAll('[data-route]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.route));
  });

  // Drive Status Indicator
  const driveBox = document.getElementById('sidebar-drive-indicator');
  const driveOk = appState.driveStatus?.configured;
  driveBox.innerHTML = `
    <span class="w-2 h-2 rounded-full shrink-0 ${driveOk ? 'bg-emerald-500' : 'bg-amber-500'}"></span>
    <span class="truncate">${driveOk ? 'Google Drive: เชื่อมต่อแล้ว' : 'Drive: โหมดสำรอง (DB)'}</span>
  `;

  refreshIcons();
}

async function renderActiveRoute() {
  if (appState.currentRoute === '__no_access__') {
    document.getElementById('page-title').textContent = 'ไม่มีสิทธิ์เข้าถึงเมนู';
    document.getElementById('page-subtitle').textContent = 'กรุณาติดต่อฝ่ายบริหารเพื่อเปิดสิทธิ์เมนูให้ตำแหน่งของท่าน';
    renderSidebar();
    document.getElementById('main-content').innerHTML = `
      <div class="card p-10 text-center space-y-2">
        <div class="text-slate-800 font-display font-semibold text-base">ยังไม่มีเมนูที่เปิดสิทธิ์สำหรับตำแหน่งของท่าน</div>
        <p class="text-sm text-slate-500">กรุณาติดต่อฝ่ายบริหาร (MANAGEMENT) เพื่อตั้งค่าสิทธิ์การเข้าถึงเมนู</p>
      </div>
    `;
    return;
  }

  const item = flatMenu.find((m) => m.id === appState.currentRoute) || flatMenu[0];
  document.getElementById('page-title').textContent = item.label;
  document.getElementById('page-subtitle').textContent = item.subtitle;

  renderSidebar();

  const main = document.getElementById('main-content');
  main.innerHTML = loadingState();
  try {
    await item.render(main, {
      user: appState.user,
      allowedMenus: appState.allowedMenus,
      navigate,
      canSeeCosts: canSeeCosts(),
      onPermissionsUpdated: (nextMenus) => {
        if (Array.isArray(nextMenus)) {
          appState.allowedMenus = nextMenus;
          appState._permissionsLoaded = true;
          renderSidebar();
        }
      },
    });
    refreshIcons();
  } catch (err) {
    main.innerHTML = `
      <div class="card p-8 text-center">
        <div class="text-rose-600 font-display font-semibold mb-1">ไม่สามารถโหลดหน้านี้ได้</div>
        <p class="text-sm text-slate-600">${escapeHtml(err.message)}</p>
      </div>
    `;
  }
}

function showAppShell() {
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  document.getElementById('topbar-user-name').textContent = appState.user.fullName;
  document.getElementById('topbar-user-role').textContent =
    ROLE_LABELS[appState.user.role] || appState.user.role;

  const hashRoute = window.location.hash.replace('#', '') || 'dashboard';
  navigate(hashRoute);
}

function showLoginScreen() {
  appState.user = null;
  appState.allowedMenus = [];
  appState._permissionsLoaded = false;
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('login-view').classList.remove('hidden');
  refreshIcons();
}

function setupEventListeners() {
  const loginForm = document.getElementById('login-form');
  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('login-error');
    const btn = document.getElementById('login-submit-btn');
    errBox.classList.add('hidden');
    btn.disabled = true;

    try {
      const username = document.getElementById('login-username').value.trim();
      const password = document.getElementById('login-password').value;
      const res = await api.post('/api/auth/login', { username, password });
      appState.user = res.data.user;
      appState.allowedMenus = res.data.allowedMenus || [];
      appState._permissionsLoaded = true;
      appState.shopProfile = res.data.shopProfile;
      appState.driveStatus = res.data.driveStatus;
      toast(`ยินดีต้อนรับ ${appState.user.fullName}`, 'success');
      showAppShell();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  });

  document.querySelectorAll('.quick-login-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('login-username').value = btn.dataset.quickUser;
      document.getElementById('login-password').value = '123456';
      loginForm.requestSubmit();
    });
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    try {
      await api.post('/api/auth/logout');
    } catch {
      // ignore
    }
    toast('ออกจากระบบเรียบร้อยแล้ว', 'info');
    showLoginScreen();
  });

  document.getElementById('btn-change-password').addEventListener('click', () => {
    openModal({
      title: 'เปลี่ยนรหัสผ่านบัญชีของฉัน',
      size: 'sm',
      bodyHtml: `
        <form id="chg-pwd-form" class="space-y-4">
          <div>
            <label class="form-label">รหัสผ่านเดิม</label>
            <input type="password" name="currentPassword" required class="input-field" />
          </div>
          <div>
            <label class="form-label">รหัสผ่านใหม่ (อย่างน้อย 6 ตัวอักษร)</label>
            <input type="password" name="newPassword" required minlength="6" class="input-field" />
          </div>
        </form>
      `,
      footerHtml: `
        <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
        <button type="submit" form="chg-pwd-form" class="btn-primary">บันทึกรหัสผ่านใหม่</button>
      `,
      onMount(overlay, close) {
        overlay.querySelector('#chg-pwd-form').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          try {
            await api.post('/api/auth/change-password', Object.fromEntries(fd));
            toast('เปลี่ยนรหัสผ่านเรียบร้อยแล้ว');
            close();
          } catch (err) {
            toast(err.message, 'error');
          }
        });
      },
    });
  });

  window.addEventListener('hashchange', () => {
    if (!appState.user) return;
    const route = window.location.hash.replace('#', '') || 'dashboard';
    if (route !== appState.currentRoute) {
      navigate(route);
    }
  });

  window.addEventListener('bw:unauthorized', () => {
    toast('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่', 'warning');
    showLoginScreen();
  });
}

async function bootstrap() {
  setupEventListeners();
  try {
    const res = await api.get('/api/auth/me');
    appState.user = res.data.user;
    appState.allowedMenus = res.data.allowedMenus || [];
    appState._permissionsLoaded = true;
    appState.shopProfile = res.data.shopProfile;
    appState.driveStatus = res.data.driveStatus;
    showAppShell();
  } catch {
    showLoginScreen();
  }
}

bootstrap();
