const mongoose = require('mongoose');
const RolePermission = require('../models/RolePermission');
const { ROLES, ROLE_LIST, ROLE_LABELS_TH, COST_RESTRICTED_ROLES } = require('../config/constants');

const MENU_DEFINITIONS = [
  {
    id: 'dashboard',
    section: 'ภาพรวมและการอนุมัติ',
    label: 'แดชบอร์ดภาพรวม',
    description: 'สรุปสถานะรถ สต็อก งานบริการ และตัวเลขสำคัญของโชว์รูม',
  },
  {
    id: 'approvals',
    section: 'ภาพรวมและการอนุมัติ',
    label: 'ศูนย์อนุมัติ (Approval)',
    description: 'อนุมัติราคารับซื้อมือ 2, ใบสั่งซื้อ PO, ส่วนลดพิเศษ, ปรับสต็อก และ VOID เอกสาร',
  },
  {
    id: 'purchasing',
    section: 'กระบวนการรถเข้าและสต็อก',
    label: 'จัดซื้อ & ประเมิน (ใบที่ 1)',
    description: 'ใบประเมินรับซื้อมือ 2, ใบสั่งซื้อรถใหม่ (PO) และใบสั่งซื้ออะไหล่/ชุดแต่ง',
  },
  {
    id: 'inspection',
    section: 'กระบวนการรถเข้าและสต็อก',
    label: 'ตรวจสภาพ & QC (ใบที่ 2)',
    description: 'ตรวจสภาพรถมือ 2 (ใบที่ 1) และตรวจรับเตรียมรถ PDI / เก็บงาน / QC ชุดแต่ง (ใบที่ 2)',
  },
  {
    id: 'vehicles',
    section: 'กระบวนการรถเข้าและสต็อก',
    label: 'คลังรถรายคัน (VIN)',
    description: 'จัดการสต็อกรถ Honda & Yamaha, สถานะเล่มเขียว/จดทะเบียน/พ.ร.บ. และรถค้างสต็อก',
  },
  {
    id: 'inventory',
    section: 'กระบวนการรถเข้าและสต็อก',
    label: 'คลังอะไหล่ & ชุดแต่ง',
    description: 'บริหารสต็อก 3 คลัง (พร้อมขาย / เคลม / ชำรุด), รับของเข้า PO และขอปรับยอดสต็อก',
  },
  {
    id: 'sales',
    section: 'การขาย ส่งมอบ และศูนย์บริการ',
    label: 'งานขาย & ไฟแนนซ์ (ใบที่ 3)',
    description: 'จองรถ คำนวณผ่อนไฟแนนซ์ภายนอกพร้อมบวกชุดแต่งพ่วงยอดจัด และติดตามผลไฟแนนซ์',
  },
  {
    id: 'pos',
    section: 'การขาย ส่งมอบ และศูนย์บริการ',
    label: 'ขายหน้าร้าน (POS)',
    description: 'ขายอะไหล่ ชุดแต่ง และผลิตภัณฑ์ดูแลรถหน้าร้าน ตัดสต็อกพร้อมออกใบเสร็จ A4',
  },
  {
    id: 'deliveries',
    section: 'การขาย ส่งมอบ และศูนย์บริการ',
    label: 'ส่งมอบรถ (ใบที่ 4)',
    description: 'ตรวจสอบ 3 เงื่อนไขล็อกก่อนปล่อยรถ ยืนยันส่งมอบ และสร้างลูกหนี้ไฟแนนซ์อัตโนมัติ',
  },
  {
    id: 'service-jobs',
    section: 'การขาย ส่งมอบ และศูนย์บริการ',
    label: 'ศูนย์บริการ & ใบงานช่าง',
    description: 'เปิดใบงานช่าง (ซ่อม/แต่ง/เคลม), อ่านบัตรประชาชนลูกค้า, เลือกรายการบริการพร้อมราคา, ตรวจ QC และออกบิล',
  },
  {
    id: 'part-requisitions',
    section: 'การขาย ส่งมอบ และศูนย์บริการ',
    label: 'ใบเบิกอะไหล่ (ช่าง / สต็อก)',
    description: 'ฝ่ายช่างออกใบเบิกอะไหล่ก่อนทำงาน และฝ่ายสต็อกตรวจสอบอนุมัติจ่ายอะไหล่ตัดสต็อกอย่างเป็นระบบ',
  },
  {
    id: 'members',
    section: 'การขาย ส่งมอบ และศูนย์บริการ',
    label: 'สมาชิก',
    description: 'ฐานข้อมูลสมาชิก/ลูกค้า บุคคลธรรมดาและนิติบุคคล พร้อมอ่านบัตรประชาชนอัตโนมัติ',
  },
  {
    id: 'accounting',
    section: 'บัญชีและการตั้งค่าระบบ',
    label: 'บัญชี & ภาษี (VAT / AR / AP)',
    description: 'ยืนยันรับเงินใบที่ 3, ใบกำกับภาษี VAT 7%, ใบสำคัญจ่าย PV, ลูกหนี้ไฟแนนซ์, ผังบัญชี 5 หมวด และสมุดรายวัน',
  },
  {
    id: 'financial-reports',
    section: 'บัญชีและการตั้งค่าระบบ',
    label: 'งบการเงิน & รายงานบริหาร',
    description: 'งบกำไรขาดทุน (P&L), งบดุลย่อ, รายงานรถค้าง/เงินจม, กำไรรายคัน, ไฟแนนซ์ค้างรับ และเงินถอนเจ้าของ',
    financeOnly: true,
  },
  {
    id: 'masters',
    section: 'บัญชีและการตั้งค่าระบบ',
    label: 'ข้อมูลหลัก & ตั้งค่า',
    description: 'รุ่นรถ, ไฟแนนซ์, คู่ค้า และตั้งค่าร้าน / สถานะ Google Drive',
  },
  {
    id: 'employees',
    section: 'บัญชีและการตั้งค่าระบบ',
    label: 'จัดการพนักงาน',
    description: 'สร้างบัญชีพนักงาน กำหนดฝ่าย รีเซ็ตรหัสผ่าน และเปิด-ระงับการเข้าใช้งานระบบ',
  },
  {
    id: 'permissions',
    section: 'บัญชีและการตั้งค่าระบบ',
    label: 'จัดการสิทธิ์เมนู (RBAC)',
    description: 'กำหนดว่าแต่ละตำแหน่ง/ฝ่ายสามารถเข้าถึงเมนูใดได้บ้าง (เฉพาะฝ่ายบริหาร)',
    managementOnly: true,
  },
  {
    id: 'audit-logs',
    section: 'บัญชีและการตั้งค่าระบบ',
    label: 'ประวัติระบบ (Audit Log)',
    description: 'บันทึกการสร้าง แก้ไข อนุมัติ และยกเลิกเอกสารสำคัญทั้งหมดในระบบ',
  },
];

const ALL_MENU_IDS = MENU_DEFINITIONS.map((m) => m.id);
const VALID_MENU_SET = new Set(ALL_MENU_IDS);

// Safety locks: prevent Management from locking themselves out or escalating non-management to edit RBAC
const LOCKED_MANAGEMENT_MENUS = ['dashboard', 'members', 'masters', 'employees', 'permissions'];
const MANAGEMENT_ONLY_MENUS = ['permissions'];
const FINANCE_ONLY_MENUS = ['financial-reports'];

const DEFAULT_ROLE_MENUS = {
  [ROLES.MANAGEMENT]: [...ALL_MENU_IDS],
  [ROLES.PURCHASING]: ['dashboard', 'purchasing', 'inspection', 'vehicles', 'inventory', 'masters'],
  [ROLES.INSPECTION]: ['dashboard', 'inspection', 'vehicles', 'inventory', 'deliveries', 'service-jobs', 'part-requisitions'],
  [ROLES.INVENTORY]: ['dashboard', 'purchasing', 'inspection', 'vehicles', 'inventory', 'service-jobs', 'part-requisitions'],
  [ROLES.SALES]: ['dashboard', 'purchasing', 'vehicles', 'inventory', 'sales', 'pos', 'deliveries', 'service-jobs', 'members', 'masters'],
  [ROLES.ACCOUNTING]: ['dashboard', 'inspection', 'vehicles', 'sales', 'pos', 'deliveries', 'service-jobs', 'part-requisitions', 'members', 'accounting', 'financial-reports', 'masters', 'audit-logs'],
  [ROLES.MECHANIC]: ['dashboard', 'service-jobs', 'part-requisitions', 'inspection', 'members'],
};

let cachedMatrix = null;
let cacheExpiresAt = 0;
const CACHE_TTL_MS = 30 * 1000;

function clearPermissionCache() {
  cachedMatrix = null;
  cacheExpiresAt = 0;
}

function sanitizeRoleMenus(role, menusInput) {
  const raw = Array.isArray(menusInput) ? menusInput : DEFAULT_ROLE_MENUS[role] || [];
  const chosen = new Set();

  for (const id of raw) {
    if (!VALID_MENU_SET.has(id)) continue;
    if (role !== ROLES.MANAGEMENT && MANAGEMENT_ONLY_MENUS.includes(id)) continue;
    if (![ROLES.MANAGEMENT, ROLES.ACCOUNTING].includes(role) && FINANCE_ONLY_MENUS.includes(id)) continue;
    chosen.add(id);
  }

  if (role === ROLES.MANAGEMENT) {
    for (const locked of LOCKED_MANAGEMENT_MENUS) {
      chosen.add(locked);
    }
  }

  // Return in canonical MENU_DEFINITIONS order
  return ALL_MENU_IDS.filter((id) => chosen.has(id));
}

function cloneDefaultMatrix() {
  const out = {};
  for (const role of ROLE_LIST) {
    out[role] = sanitizeRoleMenus(role, DEFAULT_ROLE_MENUS[role]);
  }
  return out;
}

async function getPermissionsMatrix({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedMatrix && now < cacheExpiresAt) {
    return cachedMatrix;
  }

  const matrix = cloneDefaultMatrix();

  // If MongoDB is connected, overlay persisted overrides
  if (mongoose.connection.readyState === 1) {
    const docs = await RolePermission.find().lean();
    for (const doc of docs) {
      if (ROLE_LIST.includes(doc.role)) {
        matrix[doc.role] = sanitizeRoleMenus(doc.role, doc.menus);
      }
    }
  }

  cachedMatrix = matrix;
  cacheExpiresAt = now + CACHE_TTL_MS;
  return matrix;
}

async function getAllowedMenusForRole(role) {
  const matrix = await getPermissionsMatrix();
  return matrix[role] || [];
}

async function hasAnyMenuPermission(role, menuIds = []) {
  if (!role) return false;
  if (!menuIds || !menuIds.length) return true;
  const allowed = await getAllowedMenusForRole(role);
  return menuIds.some((m) => allowed.includes(m));
}

async function savePermissionsMatrix(matrixInput, userId = null) {
  if (!matrixInput || typeof matrixInput !== 'object') {
    throw new Error('รูปแบบข้อมูลสิทธิ์เมนูไม่ถูกต้อง');
  }

  const current = await getPermissionsMatrix({ forceRefresh: true });
  const nextMatrix = {};

  for (const role of ROLE_LIST) {
    const incoming = Object.prototype.hasOwnProperty.call(matrixInput, role)
      ? matrixInput[role]
      : current[role];
    const sanitized = sanitizeRoleMenus(role, incoming);
    nextMatrix[role] = sanitized;

    await RolePermission.findOneAndUpdate(
      { role },
      { $set: { role, menus: sanitized, updatedBy: userId } },
      { upsert: true, new: true }
    );
  }

  clearPermissionCache();
  cachedMatrix = nextMatrix;
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  return nextMatrix;
}

async function resetPermissionsToDefault(userId = null) {
  const defaults = cloneDefaultMatrix();
  for (const role of ROLE_LIST) {
    await RolePermission.findOneAndUpdate(
      { role },
      { $set: { role, menus: defaults[role], updatedBy: userId } },
      { upsert: true, new: true }
    );
  }
  clearPermissionCache();
  cachedMatrix = defaults;
  cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  return defaults;
}

function getPermissionMetadata() {
  return {
    menus: MENU_DEFINITIONS,
    roles: ROLE_LIST.map((r) => ({
      code: r,
      label: ROLE_LABELS_TH[r] || r,
      costRestricted: COST_RESTRICTED_ROLES.includes(r),
    })),
    defaults: cloneDefaultMatrix(),
    lockedManagementMenus: LOCKED_MANAGEMENT_MENUS,
    managementOnlyMenus: MANAGEMENT_ONLY_MENUS,
    financeOnlyMenus: FINANCE_ONLY_MENUS,
    costRestrictedRoles: COST_RESTRICTED_ROLES,
  };
}

module.exports = {
  MENU_DEFINITIONS,
  ALL_MENU_IDS,
  DEFAULT_ROLE_MENUS,
  LOCKED_MANAGEMENT_MENUS,
  MANAGEMENT_ONLY_MENUS,
  FINANCE_ONLY_MENUS,
  sanitizeRoleMenus,
  getPermissionsMatrix,
  getAllowedMenusForRole,
  hasAnyMenuPermission,
  savePermissionsMatrix,
  resetPermissionsToDefault,
  clearPermissionCache,
  getPermissionMetadata,
};
