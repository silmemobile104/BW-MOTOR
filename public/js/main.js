import { api } from './api.js';
import { ROLE_LABELS, escapeHtml } from './utils/format.js';
import { toast, openModal, refreshIcons, loadingState } from './utils/ui.js';

import { renderWorkspaceHome } from './components/workspaceHome.js';
import { mountGlobalSearch } from './components/globalSearch.js';
import { openVehicle360 } from './components/vehicle360.js';
import { initGlobalActionMenus, closeActionMenu } from './components/tableKit.js';
import { friendlyErrorMessage } from './components/uiKit.js';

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
import { renderFinancialReports } from './modules/financialReports.js';
import { renderMasters } from './modules/masters.js';
import { renderEmployees } from './modules/employees.js';
import { renderPermissions } from './modules/permissions.js';
import { renderAuditLogs } from './modules/auditLogs.js';

const ALL = ['MANAGEMENT', 'PURCHASING', 'INSPECTION', 'INVENTORY', 'SALES', 'ACCOUNTING', 'MECHANIC'];
const ADMIN_SUB_TABS = [
  { id: 'employees', label: 'จัดการพนักงาน', icon: 'users', render: renderEmployees },
  { id: 'permissions', label: 'จัดการสิทธิ์เมนู (RBAC)', icon: 'user-cog', render: renderPermissions },
  { id: 'audit-logs', label: 'ประวัติระบบ (Audit Log)', icon: 'history', render: renderAuditLogs },
];

async function renderSystemAdmin(container, ctx) {
  const available = ADMIN_SUB_TABS.filter((t) => hasMenuAccess(t.id));
  if (!available.length) {
    container.innerHTML = `<div class="card p-8 text-center text-sm text-slate-500">ไม่มีสิทธิ์เข้าถึงส่วนการตั้งค่าระบบนี้</div>`;
    return;
  }
  let activeTab = ctx.routeParams?.initialTab;
  if (!available.some((t) => t.id === activeTab)) {
    activeTab = available[0].id;
  }

  const mountTab = async (tabId) => {
    activeTab = tabId;
    container.querySelectorAll('[data-sys-tab]').forEach((b) => {
      b.classList.toggle('active', b.dataset.sysTab === tabId);
    });
    const host = container.querySelector('#sys-admin-host');
    host.innerHTML = loadingState();
    const def = available.find((t) => t.id === tabId) || available[0];
    if (window.location.hash !== `#${def.id}`) {
      history.replaceState(null, '', `#${def.id}`);
    }
    try {
      await def.render(host, ctx);
      refreshIcons();
    } catch (err) {
      host.innerHTML = `<div class="card p-8 text-center text-rose-600 text-sm">${escapeHtml(friendlyErrorMessage(err))}</div>`;
    }
  };

  container.innerHTML = `
    <div class="space-y-4">
      <div class="card px-3 flex items-center gap-1 overflow-x-auto">
        ${available
          .map(
            (t) => `
          <button type="button" data-sys-tab="${t.id}" class="sub-tab ${t.id === activeTab ? 'active' : ''}">
            <i data-lucide="${t.icon}" class="w-4 h-4"></i>
            <span>${escapeHtml(t.label)}</span>
          </button>`
          )
          .join('')}
      </div>
      <div id="sys-admin-host"></div>
    </div>
  `;
  container.querySelectorAll('[data-sys-tab]').forEach((b) => {
    b.addEventListener('click', () => mountTab(b.dataset.sysTab));
  });
  refreshIcons();
  await mountTab(activeTab);
}

// 6 Grouped Sidebar Sections (preserving all 18 canonical permissionService menu IDs)
const MENU_CONFIG = [
  {
    section: 'หน้าหลัก',
    items: [
      {
        id: 'workspace',
        label: 'งานที่ต้องทำวันนี้',
        subtitle: 'คิวงานที่รอคุณดำเนินการประจำวัน แยกตามหน้าที่ของฝ่าย',
        icon: 'check-square',
        roles: ALL,
        alwaysVisible: true,
        badgeKey: 'workspace',
        badgeTone: 'amber',
        render: renderWorkspaceHome,
      },
      {
        id: 'dashboard',
        label: 'ภาพรวมผู้บริหาร & รายงาน',
        altLabel: 'ภาพรวมโชว์รูม',
        subtitle: 'สรุปสถานะรถ สต็อก งานบริการ และตัวเลขสำคัญของโชว์รูม',
        icon: 'layout-dashboard',
        roles: ALL,
        render: renderDashboard,
      },
      {
        id: 'approvals',
        label: 'ศูนย์อนุมัติรายการ',
        subtitle: 'อนุมัติราคารับซื้อมือ 2, ใบสั่งซื้อ PO, ส่วนลดพิเศษ, ปรับสต็อก และ VOID เอกสาร',
        icon: 'shield-check',
        roles: ['MANAGEMENT'],
        badgeKey: 'approvals',
        badgeTone: 'rose',
        render: renderApprovals,
      },
    ],
  },
  {
    section: 'ซื้อรถ & เตรียมรถ',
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
        label: 'ตรวจรับ & เตรียมรถ QC (ใบที่ 2)',
        subtitle: 'ตรวจสภาพรถมือ 2 (ใบที่ 1) และตรวจรับเตรียมรถ PDI / เก็บงาน / QC ชุดแต่ง (ใบที่ 2)',
        icon: 'clipboard-check',
        roles: ['MANAGEMENT', 'INSPECTION', 'INVENTORY', 'ACCOUNTING', 'PURCHASING', 'MECHANIC'],
        render: renderInspection,
      },
    ],
  },
  {
    section: 'คลังรถ & อะไหล่',
    items: [
      {
        id: 'vehicles',
        label: 'คลังรถจักรยานยนต์',
        subtitle: 'จัดการสต็อกรถ Honda & Yamaha, สถานะเล่มเขียว/จดทะเบียน/พ.ร.บ. และรถค้างสต็อก',
        icon: 'bike',
        roles: ['MANAGEMENT', 'PURCHASING', 'INSPECTION', 'INVENTORY', 'SALES', 'ACCOUNTING'],
        render: renderVehicles,
      },
      {
        id: 'inventory',
        label: 'คลังอะไหล่ / ชุดแต่ง / น้ำยา',
        subtitle: 'บริหารสต็อก 3 คลัง (พร้อมขาย / เคลม / ชำรุด), รับของเข้า PO และขอปรับยอดสต็อก',
        icon: 'boxes',
        roles: ['MANAGEMENT', 'INVENTORY', 'PURCHASING', 'SALES', 'INSPECTION'],
        render: renderInventory,
      },
      {
        id: 'part-requisitions',
        label: 'ใบเบิกอะไหล่',
        subtitle: 'ฝ่ายช่างออกใบเบิกอะไหล่ (REQ) ให้ฝ่ายสต็อกอนุมัติจ่ายและตัดสต็อกเข้าใบงาน/ใบเตรียมรถ',
        icon: 'clipboard-list',
        roles: ['MANAGEMENT', 'MECHANIC', 'INVENTORY', 'INSPECTION', 'ACCOUNTING'],
        badgeKey: 'partRequisitions',
        badgeTone: 'amber',
        render: renderPartRequisitions,
      },
    ],
  },
  {
    section: 'งานขาย & ส่งมอบ',
    items: [
      {
        id: 'sales',
        label: 'ขายรถ & ไฟแนนซ์',
        subtitle: 'จองรถ คำนวณผ่อนไฟแนนซ์พร้อมชุดแต่งพ่วงยอดจัด และติดตามผลไฟแนนซ์ (ใบที่ 3)',
        icon: 'badge-dollar-sign',
        roles: ['MANAGEMENT', 'SALES', 'ACCOUNTING'],
        render: renderSales,
      },
      {
        id: 'deliveries',
        label: 'ส่งมอบรถ (ใบที่ 4)',
        subtitle: 'ตรวจสอบ 3 เงื่อนไขล็อกก่อนปล่อยรถ ยืนยันส่งมอบ และสร้างลูกหนี้ไฟแนนซ์อัตโนมัติ',
        icon: 'key',
        roles: ['MANAGEMENT', 'SALES', 'INSPECTION', 'ACCOUNTING'],
        badgeKey: 'deliveries',
        badgeTone: 'emerald',
        render: renderDeliveries,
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
        id: 'members',
        label: 'ลูกค้า & สมาชิก',
        subtitle: 'ฐานข้อมูลสมาชิก / ลูกค้า บุคคลธรรมดาและนิติบุคคล พร้อมอ่านบัตรประชาชนอัตโนมัติ',
        icon: 'contact',
        roles: ['MANAGEMENT', 'SALES', 'ACCOUNTING', 'MECHANIC'],
        render: renderMembers,
      },
    ],
  },
  {
    section: 'ศูนย์บริการ',
    items: [
      {
        id: 'service-jobs',
        label: 'งานซ่อม / แต่ง / เคลม',
        subtitle: 'เปิดใบงานช่างอ่านบัตรลูกค้า เลือกรายการบริการพร้อมราคา ออกใบเบิกอะไหล่ ตรวจ QC และออกบิล',
        icon: 'wrench',
        roles: ['MANAGEMENT', 'MECHANIC', 'SALES', 'INSPECTION', 'INVENTORY', 'ACCOUNTING'],
        render: renderServiceJobs,
      },
      {
        id: 'service-catalog',
        label: 'แคตตาล็อกบริการ',
        subtitle: 'จัดการรายการค่าแรงและบริการมาตรฐานของศูนย์บริการ',
        icon: 'list-checks',
        roles: ['MANAGEMENT', 'PURCHASING', 'ACCOUNTING', 'SALES'],
        shortcutTo: { route: 'masters', params: { initialTab: 'services' } },
        requiresMenu: 'masters',
      },
    ],
  },
  {
    section: 'บัญชี & ตั้งค่าระบบ',
    items: [
      {
        id: 'accounting',
        label: 'บัญชี, ใบที่ 3 & ภาษี',
        subtitle: 'ยืนยันรับเงินใบที่ 3, ใบกำกับภาษี VAT 7%, ใบสำคัญจ่าย (PV), AR/AP และสรุปปิดยอดรายวัน',
        icon: 'calculator',
        roles: ['MANAGEMENT', 'ACCOUNTING'],
        badgeKey: 'accounting',
        badgeTone: 'rose',
        render: renderAccounting,
      },
      {
        id: 'accounting-coa',
        label: 'ผังบัญชี & ค่าใช้จ่าย',
        subtitle: 'ผังบัญชี 5 หมวด (COA), สมุดรายวัน (JV), บันทึกค่าใช้จ่าย ค่าคอมไฟแนนซ์ และเงินทุนเจ้าของ',
        icon: 'book-marked',
        roles: ['MANAGEMENT', 'ACCOUNTING'],
        shortcutTo: { route: 'accounting', params: { initialTab: 'coa' } },
        requiresMenu: 'accounting',
        financeOnly: true,
      },
      {
        id: 'financial-reports',
        label: 'งบการเงิน & รายงานบริหาร',
        subtitle: 'งบกำไรขาดทุน (P&L), งบดุลย่อ, รถค้าง/เงินจม, กำไรรายคัน, ไฟแนนซ์ค้างรับ และทะเบียนเกินนัด',
        icon: 'bar-chart-3',
        roles: ['MANAGEMENT', 'ACCOUNTING'],
        render: renderFinancialReports,
      },
      {
        id: 'masters',
        label: 'ตั้งค่าร้าน & ข้อมูลหลัก',
        subtitle: 'ข้อมูลร้าน/ผู้มีอำนาจลงนาม, รุ่นรถ Honda/Yamaha, บริษัทไฟแนนซ์ และคู่ค้า',
        icon: 'database',
        roles: ['MANAGEMENT', 'PURCHASING', 'SALES', 'ACCOUNTING'],
        render: renderMasters,
      },
      {
        id: 'system-admin',
        label: 'พนักงาน, สิทธิ์ & ประวัติระบบ',
        subtitle: 'จัดการบัญชีพนักงาน กำหนดสิทธิ์เมนู (RBAC) และตรวจสอบประวัติการใช้งาน (Audit Log)',
        icon: 'settings',
        roles: ['MANAGEMENT', 'ACCOUNTING'],
        requiresAny: ['employees', 'permissions', 'audit-logs'],
        render: renderSystemAdmin,
      },
    ],
  },
];

export const appState = {
  user: null,
  allowedMenus: [],
  shopProfile: null,
  driveStatus: null,
  currentRoute: 'workspace',
  activeSidebarId: 'workspace',
  routeParams: {},
  badges: {},
};

const flatMenu = MENU_CONFIG.flatMap((s) => s.items);
let globalSearchMounted = false;

export function canSeeCosts() {
  return appState.user && !['INSPECTION', 'INVENTORY', 'SALES', 'MECHANIC'].includes(appState.user.role);
}

export function hasMenuAccess(menuId) {
  if (!appState.user) return false;
  if (menuId === 'workspace') return true;
  if (menuId === 'system-admin') {
    return ['employees', 'permissions', 'audit-logs'].some((id) => hasMenuAccess(id));
  }
  const target = flatMenu.find((m) => m.id === menuId);
  if (target?.shortcutTo) {
    if (target.financeOnly && !['MANAGEMENT', 'ACCOUNTING'].includes(appState.user.role)) return false;
    return target.requiresMenu ? hasMenuAccess(target.requiresMenu) : hasMenuAccess(target.shortcutTo.route);
  }
  if (Array.isArray(appState.allowedMenus) && appState.allowedMenus.length > 0) {
    return appState.allowedMenus.includes(menuId);
  }
  if (Array.isArray(appState.allowedMenus) && appState.allowedMenus.length === 0 && appState._permissionsLoaded) {
    return false;
  }
  return Boolean(target && target.roles.includes(appState.user.role));
}

function getItemLabel(item) {
  if (item.id === 'dashboard' && appState.user && !['MANAGEMENT', 'ACCOUNTING'].includes(appState.user.role)) {
    return item.altLabel || item.label;
  }
  return item.label;
}

export function navigate(routeId, routeParams = {}) {
  closeActionMenu();
  let targetId = routeId || 'workspace';
  let params = { ...(routeParams || {}) };
  let sidebarId = targetId;

  // Map legacy/direct admin hashes into the tabbed system-admin view
  if (['employees', 'permissions', 'audit-logs'].includes(targetId)) {
    if (hasMenuAccess(targetId)) {
      params.initialTab = targetId;
      targetId = 'system-admin';
      sidebarId = 'system-admin';
    }
  }

  // Resolve sidebar shortcuts
  const shortcutItem = flatMenu.find((m) => m.id === targetId && m.shortcutTo);
  if (shortcutItem && hasMenuAccess(shortcutItem.id)) {
    sidebarId = shortcutItem.id;
    targetId = shortcutItem.shortcutTo.route;
    params = { ...(shortcutItem.shortcutTo.params || {}), ...params };
  }

  const target = flatMenu.find((m) => m.id === targetId && !m.shortcutTo);
  if (!target || !hasMenuAccess(targetId)) {
    targetId = hasMenuAccess('workspace')
      ? 'workspace'
      : flatMenu.find((m) => !m.shortcutTo && hasMenuAccess(m.id))?.id || '__no_access__';
    sidebarId = targetId;
  }

  // Highlight matching shortcut when navigating directly with initialTab
  if (targetId === 'accounting' && params.initialTab === 'coa') sidebarId = 'accounting-coa';
  if (targetId === 'masters' && params.initialTab === 'services') sidebarId = 'service-catalog';

  appState.currentRoute = targetId;
  appState.activeSidebarId = sidebarId;
  appState.routeParams = params;

  const hashName = targetId === 'system-admin' && params.initialTab ? params.initialTab : targetId;
  if (targetId !== '__no_access__' && window.location.hash !== `#${hashName}`) {
    window.location.hash = `#${hashName}`;
  }
  renderActiveRoute();
}

const BADGE_PILL_TONE = {
  rose: 'bg-rose-100 text-rose-700',
  amber: 'bg-amber-100 text-amber-700',
  emerald: 'bg-emerald-100 text-emerald-700',
};
const BADGE_DOT_TONE = {
  rose: 'bg-rose-500',
  amber: 'bg-amber-500',
  emerald: 'bg-emerald-500',
};

function renderSidebar() {
  const nav = document.getElementById('sidebar-nav');
  if (!nav) return;

  let html = '';
  for (const group of MENU_CONFIG) {
    const visibleItems = group.items.filter((i) => hasMenuAccess(i.id));
    if (!visibleItems.length) continue;
    html += `<div class="nav-section-title">${escapeHtml(group.section)}</div>`;
    for (const item of visibleItems) {
      const label = getItemLabel(item);
      const isActive = appState.activeSidebarId === item.id;
      const count = item.badgeKey ? Number(appState.badges?.[item.badgeKey] || 0) : 0;
      const pillTone = isActive
        ? 'bg-[#1D4ED8] text-white'
        : BADGE_PILL_TONE[item.badgeTone] || BADGE_PILL_TONE.amber;
      const dotTone = BADGE_DOT_TONE[item.badgeTone] || BADGE_DOT_TONE.amber;
      html += `
        <button type="button" data-route="${item.id}" title="${escapeHtml(label)}"
          class="nav-item ${isActive ? 'active' : ''}">
          <i data-lucide="${item.icon}" class="w-4 h-4 shrink-0"></i>
          <span class="sidebar-text truncate flex-1">${escapeHtml(label)}</span>
          ${
            count > 0
              ? `<span class="sidebar-badge-full inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold tabular-nums shrink-0 ${pillTone}">${
                  count > 99 ? '99+' : count
                }</span>
                <span class="sidebar-badge-dot ${dotTone}"></span>`
              : ''
          }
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
  if (driveBox) {
    const driveOk = appState.driveStatus?.configured;
    driveBox.title = driveOk ? 'Google Drive: เชื่อมต่อแล้ว' : 'Drive: โหมดสำรอง (DB)';
    driveBox.innerHTML = `
      <span class="w-2 h-2 rounded-full shrink-0 ${driveOk ? 'bg-emerald-500' : 'bg-amber-500'}"></span>
      <span class="sidebar-text truncate">${driveOk ? 'Google Drive: เชื่อมต่อแล้ว' : 'Drive: โหมดสำรอง (DB)'}</span>
    `;
  }

  refreshIcons();
}

function updateBadges(nextBadges) {
  if (!nextBadges || typeof nextBadges !== 'object') return;
  appState.badges = { ...appState.badges, ...nextBadges };
  renderSidebar();
}

async function refreshBadgesQuietly() {
  try {
    const res = await api.get('/api/workspace/my-tasks');
    if (res.data?.badges) updateBadges(res.data.badges);
  } catch {
    // Non-blocking badge refresh
  }
}

async function renderActiveRoute() {
  const main = document.getElementById('main-content');
  if (!main) return;

  // Clear previous route's delegated action menu handler so listeners never leak across pages
  if (main._bwActionHandler) {
    main.removeEventListener('bw:action', main._bwActionHandler);
    delete main._bwActionHandler;
  }

  if (appState.currentRoute === '__no_access__') {
    document.getElementById('page-title').textContent = 'ไม่มีสิทธิ์เข้าถึงเมนู';
    document.getElementById('page-subtitle').textContent = 'กรุณาติดต่อฝ่ายบริหารเพื่อเปิดสิทธิ์เมนูให้ตำแหน่งของท่าน';
    renderSidebar();
    main.innerHTML = `
      <div class="card p-10 text-center space-y-2">
        <div class="text-slate-800 font-display font-semibold text-base">ยังไม่มีเมนูที่เปิดสิทธิ์สำหรับตำแหน่งของท่าน</div>
        <p class="text-sm text-slate-500">กรุณาติดต่อฝ่ายบริหาร (MANAGEMENT) เพื่อตั้งค่าสิทธิ์การเข้าถึงเมนู</p>
      </div>
    `;
    return;
  }

  const item = flatMenu.find((m) => m.id === appState.currentRoute && !m.shortcutTo) || flatMenu[0];
  document.getElementById('page-title').textContent = getItemLabel(item);
  document.getElementById('page-subtitle').textContent = item.subtitle;

  renderSidebar();
  main.innerHTML = loadingState();

  try {
    await item.render(main, {
      user: appState.user,
      allowedMenus: appState.allowedMenus,
      navigate,
      canSeeCosts: canSeeCosts(),
      routeParams: appState.routeParams || {},
      initialTab: appState.routeParams?.initialTab,
      onBadgesUpdated: updateBadges,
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
        <p class="text-sm text-slate-600">${escapeHtml(friendlyErrorMessage(err))}</p>
      </div>
    `;
  }
}

function applySidebarCollapse(collapsed) {
  document.body.classList.toggle('sidebar-collapsed', Boolean(collapsed));
  const btn = document.getElementById('btn-toggle-sidebar');
  if (btn) {
    btn.innerHTML = `<i data-lucide="${collapsed ? 'panel-left-open' : 'panel-left-close'}" class="w-4 h-4"></i>`;
    refreshIcons();
  }
}

function triggerOpenVehicle360(vehicleId) {
  if (!vehicleId || !appState.user) return;
  openVehicle360(vehicleId, {
    navigate,
    allowedMenus: appState.allowedMenus,
    canSeeCosts: canSeeCosts(),
  });
}

function showAppShell() {
  document.getElementById('login-view').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  document.getElementById('topbar-user-name').textContent = appState.user.fullName;
  document.getElementById('topbar-user-role').textContent =
    ROLE_LABELS[appState.user.role] || appState.user.role;

  if (!globalSearchMounted) {
    globalSearchMounted = true;
    mountGlobalSearch(document.getElementById('global-search-slot'), {
      navigate,
      openVehicle360: triggerOpenVehicle360,
    });
  }

  try {
    const saved = localStorage.getItem('bw_sidebar_collapsed') === '1';
    applySidebarCollapse(saved);
  } catch {
    // ignore storage errors
  }

  const hashRoute = window.location.hash.replace('#', '').trim() || 'workspace';
  navigate(hashRoute);
  if (hashRoute !== 'workspace') {
    refreshBadgesQuietly();
  }
}

function showLoginScreen() {
  appState.user = null;
  appState.allowedMenus = [];
  appState._permissionsLoaded = false;
  appState.badges = {};
  document.getElementById('drawer-root').innerHTML = '';
  document.getElementById('modal-root').innerHTML = '';
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('login-view').classList.remove('hidden');
  refreshIcons();
}

function setupEventListeners() {
  initGlobalActionMenus();

  // Global delegated trigger for Vehicle 360° Slide-Over Drawer
  document.addEventListener('click', (e) => {
    const el = e.target.closest?.('[data-veh360]');
    if (!el || !appState.user) return;
    e.preventDefault();
    triggerOpenVehicle360(el.getAttribute('data-veh360'));
  });

  document.getElementById('btn-toggle-sidebar')?.addEventListener('click', () => {
    const next = !document.body.classList.contains('sidebar-collapsed');
    applySidebarCollapse(next);
    try {
      localStorage.setItem('bw_sidebar_collapsed', next ? '1' : '0');
    } catch {
      // ignore
    }
  });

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
      errBox.textContent = friendlyErrorMessage(err);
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
            toast(friendlyErrorMessage(err), 'error');
          }
        });
      },
    });
  });

  window.addEventListener('hashchange', () => {
    if (!appState.user) return;
    const route = window.location.hash.replace('#', '').trim() || 'workspace';
    if (route === appState.currentRoute) return;
    if (appState.currentRoute === 'system-admin' && route === appState.routeParams?.initialTab) return;
    navigate(route);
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
