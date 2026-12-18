const ROLES = {
  MANAGEMENT: 'MANAGEMENT',
  PURCHASING: 'PURCHASING',
  INSPECTION: 'INSPECTION',
  INVENTORY: 'INVENTORY',
  SALES: 'SALES',
  ACCOUNTING: 'ACCOUNTING',
  MECHANIC: 'MECHANIC',
};

const ROLE_LIST = Object.values(ROLES);

const ROLE_LABELS_TH = {
  MANAGEMENT: 'ฝ่ายบริหาร',
  PURCHASING: 'ฝ่ายจัดซื้อ',
  INSPECTION: 'ฝ่ายตรวจสอบรถ',
  INVENTORY: 'ฝ่ายสต็อก',
  SALES: 'ฝ่ายขาย',
  ACCOUNTING: 'ฝ่ายบัญชี',
  MECHANIC: 'ฝ่ายช่าง',
};

// Roles strictly forbidden from viewing purchase costs, unit costs, or profit margins
const COST_RESTRICTED_ROLES = [ROLES.INSPECTION, ROLES.INVENTORY, ROLES.SALES, ROLES.MECHANIC];

const BRANDS = ['HONDA', 'YAMAHA'];

const VEHICLE_CONDITIONS = ['NEW', 'USED'];

const VEHICLE_STATUSES = [
  'DRAFT_APPRAISAL',
  'WAIT_APPROVAL',
  'WAIT_RECEIVING',
  'IN_PREP',
  'READY_FOR_SALE',
  'RESERVED',
  'FINANCE_PENDING',
  'FINANCE_APPROVED',
  'READY_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
];

const PRODUCT_CATEGORIES = ['ACCESSORY', 'PART', 'CARE'];

const STOCK_MOVEMENT_TYPES = [
  'PO_IN',
  'POS_OUT',
  'VEHICLE_PREP_OUT',
  'SALES_BUNDLE_OUT',
  'SERVICE_JOB_OUT',
  'CLAIM_MOVE',
  'AUDIT_ADJUST',
];

const PURCHASE_DOC_TYPES = ['USED_APPRAISAL', 'NEW_BIKE_PO', 'PARTS_PO'];

const APPROVAL_STATUSES = ['DRAFT', 'PENDING', 'APPROVED', 'REJECTED'];

const PREP_TYPES = ['NEW_PDI', 'USED_RECON', 'ACCESSORY_INSTALL'];

const QC_STATUSES = ['IN_PROGRESS', 'QC_PASSED', 'QC_FAILED'];

const SALE_TYPES = ['CASH', 'FINANCE'];

const FINANCE_STATUSES = ['NONE', 'SUBMITTED', 'APPROVED', 'REJECTED'];

const PAYMENT_TYPES = ['BOOKING', 'DOWN', 'CASH', 'FINANCE_PAYOUT'];

const PAYMENT_METHODS = ['CASH', 'TRANSFER', 'QR', 'CARD', 'CHEQUE'];

const SETTLEMENT_STATUSES = ['PENDING', 'PAYMENT_VERIFIED'];

const SERVICE_JOB_TYPES = ['REPAIR', 'TUNING', 'CLAIM'];

const CLAIM_CATEGORIES = ['NONE', 'OEM_HONDA_YAMAHA', 'INSURANCE', 'SHOP_WARRANTY'];

const SERVICE_JOB_STATUSES = [
  'OPEN',
  'IN_PROGRESS',
  'WAIT_PARTS',
  'WAIT_CLAIM_APPROVAL',
  'QC_PASSED',
  'COMPLETED',
  'CANCELLED',
];

const SERVICE_CATEGORIES = ['MAINTENANCE', 'REPAIR', 'TUNING', 'CARE', 'CLAIM', 'OTHER'];

const PART_REQ_STATUSES = ['PENDING', 'ISSUED', 'REJECTED', 'CANCELLED'];

const PART_REQ_REF_TYPES = ['SERVICE_JOB', 'VEHICLE_PREP', 'GENERAL'];

const ACCOUNTING_DOC_TYPES = [
  'TAX_INV_RECEIPT',
  'PAYMENT_VOUCHER',
  'AR_FINANCE',
  'AP_SUPPLIER',
  'AR_CLAIM',
  'CREDIT_NOTE',
];

const VAT_MODES = ['INCLUSIVE', 'EXCLUSIVE', 'USED_MARGIN', 'NO_VAT'];

const ACCOUNTING_STATUSES = ['UNPAID', 'PARTIAL', 'PAID', 'VOID'];

const ACCOUNT_CATEGORIES = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'];

const ACCOUNT_SUB_CATEGORIES = [
  'CURRENT_ASSET',
  'INVENTORY',
  'CURRENT_LIABILITY',
  'OWNER_CAPITAL',
  'OWNER_DRAWING',
  'SALES_REVENUE',
  'FINANCE_INCOME',
  'SERVICE_REVENUE',
  'COGS',
  'SELLING_EXPENSE',
  'ADMIN_EXPENSE',
];

const JOURNAL_ENTRY_TYPES = [
  'AUTO_PURCHASE',
  'AUTO_PREP_COST',
  'AUTO_BOOKING',
  'AUTO_DELIVERY',
  'AUTO_FINANCE_RECEIPT',
  'AUTO_POS',
  'AUTO_SERVICE_JOB',
  'MANUAL_EXPENSE',
  'MANUAL_FINANCE_COM',
  'MANUAL_EQUITY',
  'MANUAL_ADJUSTMENT',
  'REVERSAL',
];

const LEDGER_PAYMENT_CHANNELS = ['NONE', 'CASH', 'BANK_TRANSFER', 'FINANCE', 'MIXED'];

const DOC_PREFIXES = {
  USED_APPRAISAL: 'APR',
  NEW_BIKE_PO: 'PON',
  PARTS_PO: 'POP',
  VEHICLE_PREP: 'PRP',
  SALES_DEAL: 'STL',
  DELIVERY: 'DEL',
  SERVICE_JOB: 'JOB',
  PART_REQUISITION: 'REQ',
  TAX_INV_RECEIPT: 'INV',
  PAYMENT_VOUCHER: 'PV',
  AR_FINANCE: 'ARF',
  AP_SUPPLIER: 'APS',
  AR_CLAIM: 'ARC',
  CREDIT_NOTE: 'CN',
  JOURNAL_ENTRY: 'JV',
  STOCK_AUDIT: 'AUD',
};

const DEFAULT_SHOP_PROFILE = {
  shopName: process.env.SHOP_NAME || 'บริษัท บีดับบลิว มอเตอร์ จำกัด (BW MOTOR)',
  branchName: process.env.SHOP_BRANCH || 'สำนักงานใหญ่',
  taxId: process.env.SHOP_TAX_ID || '0105569001234',
  phone: process.env.SHOP_PHONE || '02-888-9999, 089-999-8888',
  address:
    process.env.SHOP_ADDRESS ||
    '188/9 ถนนพหลโยธิน แขวงลาดยาว เขตจตุจักร กรุงเทพมหานคร 10900',
  agingThresholdDays: 45,
  reservationDefaultDays: 7,
};

const DEFAULT_SERVICE_CATALOG = [
  { code: 'SRV-OIL-01', name: 'เปลี่ยนถ่ายน้ำมันเครื่อง + ตรวจเช็ก 15 จุด', category: 'MAINTENANCE', standardPrice: 120, estimatedMinutes: 20, description: 'ค่าแรงเปลี่ยนถ่ายน้ำมันเครื่องและตรวจเช็กความปลอดภัยเบื้องต้น' },
  { code: 'SRV-OIL-02', name: 'เปลี่ยนถ่ายน้ำมันเครื่อง + น้ำมันเฟืองท้าย (รถออโตเมติก)', category: 'MAINTENANCE', standardPrice: 180, estimatedMinutes: 30, description: 'เปลี่ยนถ่ายน้ำมันเครื่องพร้อมน้ำมันเฟืองท้ายและเช็กลมยาง' },
  { code: 'SRV-CHK-01', name: 'ตรวจเช็กระยะมาตรฐาน (1,000 / 4,000 กม.)', category: 'MAINTENANCE', standardPrice: 250, estimatedMinutes: 40, description: 'เช็กระบบเบรก แบตเตอรี่ ไฟส่องสว่าง ตั้งโซ่/เบรก หล่อลื่นจุดหมุน' },
  { code: 'SRV-CHK-02', name: 'ตรวจเช็กระยะใหญ่ (12,000 กม. ขึ้นไป)', category: 'MAINTENANCE', standardPrice: 450, estimatedMinutes: 60, description: 'เช็กระยะใหญ่ ล้างกรองอากาศ เช็กหัวเทียน ชุดข้าง และระบบหัวฉีด' },
  { code: 'SRV-CVT-01', name: 'ล้างชุดข้าง (CVT) + เป่าทำความสะอาดคลัตช์', category: 'MAINTENANCE', standardPrice: 300, estimatedMinutes: 45, description: 'ถอดล้างชุดชามหน้า-หลัง เม็ดตุ้ม สายพาน และผ้าคลัตช์' },
  { code: 'SRV-CVT-02', name: 'เปลี่ยนสายพานขับเคลื่อน / เม็ดตุ้ม / สไลด์ (CVT)', category: 'REPAIR', standardPrice: 350, estimatedMinutes: 45, description: 'ค่าแรงถอดเปลี่ยนสายพานและชุดเม็ดตุ้มพร้อมล้างชุดข้าง' },
  { code: 'SRV-BRK-01', name: 'เปลี่ยนผ้าเบรก (หน้า หรือ หลัง)', category: 'REPAIR', standardPrice: 120, estimatedMinutes: 20, description: 'ค่าแรงเปลี่ยนผ้าดิสก์เบรกหรือผ้าดรัมเบรกพร้อมทำความสะอาดคาลิปเปอร์' },
  { code: 'SRV-BRK-02', name: 'ไล่น้ำมันเบรก + ล้างปั๊มเบรก', category: 'REPAIR', standardPrice: 200, estimatedMinutes: 30, description: 'เปลี่ยนถ่ายและไล่ลมน้ำมันเบรก DOT 3/4' },
  { code: 'SRV-TIR-01', name: 'เปลี่ยนยางนอก / ยางใน (ต่อเส้น)', category: 'REPAIR', standardPrice: 150, estimatedMinutes: 25, description: 'ค่าแรงถอด-ใส่ยางนอกหรือยางในและเติมลมมาตรฐาน' },
  { code: 'SRV-CHN-01', name: 'เปลี่ยนชุดโซ่-สเตอร์หน้า/หลัง', category: 'REPAIR', standardPrice: 250, estimatedMinutes: 40, description: 'ถอดเปลี่ยนชุดโซ่-สเตอร์ ตั้งระยะหย่อนโซ่และหล่อลื่น' },
  { code: 'SRV-ENG-01', name: 'ตั้งวาล์ว + ล้างเรือนลิ้นเร่ง / หัวฉีด', category: 'REPAIR', standardPrice: 550, estimatedMinutes: 75, description: 'ปรับตั้งระยะห่างวาล์ว ล้างลิ้นเร่ง และรีเซ็ตกล่อง ECM' },
  { code: 'SRV-ELC-01', name: 'ตรวจเช็กระบบไฟ / เปลี่ยนแบตเตอรี่ / รีเลย์', category: 'REPAIR', standardPrice: 150, estimatedMinutes: 25, description: 'วัดไฟชาร์จ เปลี่ยนแบตเตอรี่ และตรวจสอบฟิวส์-รีเลย์' },
  { code: 'SRV-SHK-01', name: 'เปลี่ยนซีลโช้คหน้า + อัดน้ำมันโช้ค (คู่หน้า)', category: 'REPAIR', standardPrice: 450, estimatedMinutes: 60, description: 'ถอดเปลี่ยนซีลกันน้ำมัน-กันฝุ่นและอัดน้ำมันโช้คคู่หน้า' },
  { code: 'SRV-TUN-01', name: 'ค่าแรงติดตั้งชุดแต่ง (ชิลด์ / กันลาย / ตะแกรง / กระจก)', category: 'TUNING', standardPrice: 150, estimatedMinutes: 25, description: 'ติดตั้งชุดแต่งภายนอกและตรวจเช็กความแน่นหนา' },
  { code: 'SRV-TUN-02', name: 'ค่าแรงติดตั้งโช้คแต่ง / ท่อแต่ง / ปั๊มเบรกแต่ง', category: 'TUNING', standardPrice: 350, estimatedMinutes: 45, description: 'ติดตั้งอะไหล่แต่งสมรรถนะและปรับตั้งระยะปลอดภัย' },
  { code: 'SRV-CAR-01', name: 'ล้างรถ + เคลือบเงาสีพรีเมียม', category: 'CARE', standardPrice: 150, estimatedMinutes: 30, description: 'ล้างทำความสะอาด ขัดเคลือบเงาชุดสีและเคลือบดำพลาสติก' },
];

module.exports = {
  ROLES,
  ROLE_LIST,
  ROLE_LABELS_TH,
  COST_RESTRICTED_ROLES,
  BRANDS,
  VEHICLE_CONDITIONS,
  VEHICLE_STATUSES,
  PRODUCT_CATEGORIES,
  STOCK_MOVEMENT_TYPES,
  PURCHASE_DOC_TYPES,
  APPROVAL_STATUSES,
  PREP_TYPES,
  QC_STATUSES,
  SALE_TYPES,
  FINANCE_STATUSES,
  PAYMENT_TYPES,
  PAYMENT_METHODS,
  SETTLEMENT_STATUSES,
  SERVICE_JOB_TYPES,
  CLAIM_CATEGORIES,
  SERVICE_JOB_STATUSES,
  SERVICE_CATEGORIES,
  PART_REQ_STATUSES,
  PART_REQ_REF_TYPES,
  ACCOUNTING_DOC_TYPES,
  VAT_MODES,
  ACCOUNTING_STATUSES,
  ACCOUNT_CATEGORIES,
  ACCOUNT_SUB_CATEGORIES,
  JOURNAL_ENTRY_TYPES,
  LEDGER_PAYMENT_CHANNELS,
  DOC_PREFIXES,
  DEFAULT_SHOP_PROFILE,
  DEFAULT_SERVICE_CATALOG,
};
