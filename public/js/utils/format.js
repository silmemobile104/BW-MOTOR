export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function fmtMoney(val, showDashIfNull = true) {
  if (val === null || val === undefined || val === '') return showDashIfNull ? '-' : '0.00';
  return Number(val).toLocaleString('th-TH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function fmtInt(val) {
  if (val === null || val === undefined || val === '') return '0';
  return Number(val).toLocaleString('th-TH');
}

export function fmtDate(val, withTime = false) {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '-';
  const opts = {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  };
  return d.toLocaleDateString('th-TH', opts);
}

export function fmtDateInput(val) {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export const ROLE_LABELS = {
  MANAGEMENT: 'ฝ่ายบริหาร',
  PURCHASING: 'ฝ่ายจัดซื้อ',
  INSPECTION: 'ฝ่ายตรวจสอบรถ',
  INVENTORY: 'ฝ่ายสต็อก',
  SALES: 'ฝ่ายขาย',
  ACCOUNTING: 'ฝ่ายบัญชี',
  MECHANIC: 'ฝ่ายช่าง',
};

export const STATUS_CONFIG = {
  // Vehicle statuses
  DRAFT_APPRAISAL: { label: 'ร่างประเมิน', tone: 'amber' },
  WAIT_APPROVAL: { label: 'รออนุมัติ', tone: 'amber' },
  WAIT_RECEIVING: { label: 'รอตรวจรับเข้าคลัง', tone: 'amber' },
  IN_PREP: { label: 'กำลังเตรียมรถ/ปรับสภาพ', tone: 'amber' },
  READY_FOR_SALE: { label: 'พร้อมขาย', tone: 'emerald' },
  RESERVED: { label: 'ติดจอง', tone: 'sky' },
  FINANCE_PENDING: { label: 'รอผลไฟแนนซ์', tone: 'amber' },
  FINANCE_APPROVED: { label: 'อนุมัติไฟแนนซ์แล้ว', tone: 'sky' },
  READY_FOR_DELIVERY: { label: 'พร้อมส่งมอบ', tone: 'sky' },
  DELIVERED: { label: 'ส่งมอบแล้ว', tone: 'violet' },
  CANCELLED: { label: 'ยกเลิก', tone: 'rose' },

  // Approval / QC / Finance / Settlement
  DRAFT: { label: 'ร่างเอกสาร', tone: 'amber' },
  PENDING: { label: 'รออนุมัติ/รอดำเนินการ', tone: 'amber' },
  APPROVED: { label: 'อนุมัติแล้ว', tone: 'emerald' },
  REJECTED: { label: 'ไม่อนุมัติ', tone: 'rose' },
  NOT_REQUIRED: { label: 'ไม่ต้องอนุมัติ', tone: 'slate' },

  IN_PROGRESS: { label: 'กำลังดำเนินการ', tone: 'sky' },
  QC_PASSED: { label: 'QC ผ่าน', tone: 'emerald' },
  QC_FAILED: { label: 'QC ไม่ผ่าน', tone: 'rose' },

  NONE: { label: 'ยังไม่ยื่น', tone: 'slate' },
  SUBMITTED: { label: 'ยื่นไฟแนนซ์แล้ว', tone: 'amber' },
  PAYMENT_VERIFIED: { label: 'บัญชีรับเงินครบแล้ว', tone: 'emerald' },

  NOT_RECEIVED: { label: 'ยังไม่รับเข้าคลัง', tone: 'amber' },
  PARTIAL: { label: 'บางส่วน', tone: 'amber' },
  RECEIVED: { label: 'รับเข้าครบแล้ว', tone: 'emerald' },

  // Service Job & Part Requisition
  OPEN: { label: 'เปิดใบงาน', tone: 'sky' },
  WAIT_PARTS: { label: 'รออะไหล่', tone: 'amber' },
  WAIT_CLAIM_APPROVAL: { label: 'รอผลอนุมัติเคลม', tone: 'amber' },
  COMPLETED: { label: 'ปิดงานแล้ว', tone: 'emerald' },
  ACTIVE: { label: 'กำลังดำเนินการ', tone: 'sky' },
  ISSUED: { label: 'จ่ายอะไหล่แล้ว', tone: 'emerald' },

  // Accounting
  UNPAID: { label: 'ค้างชำระ/รอรับเงิน', tone: 'rose' },
  PAID: { label: 'ชำระ/รับเงินครบแล้ว', tone: 'emerald' },
  VOID: { label: 'ยกเลิก (VOID)', tone: 'rose' },
};

const TONE_CLASSES = {
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amber: 'bg-amber-50 text-amber-700 border-amber-200',
  sky: 'bg-sky-50 text-sky-700 border-sky-200',
  violet: 'bg-violet-50 text-violet-700 border-violet-200',
  rose: 'bg-rose-50 text-rose-700 border-rose-200',
  slate: 'bg-slate-100 text-slate-600 border-slate-200',
};

const TONE_DOTS = {
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  sky: 'bg-sky-500',
  violet: 'bg-violet-500',
  rose: 'bg-rose-500',
  slate: 'bg-slate-400',
};

export function statusLabel(status) {
  return STATUS_CONFIG[status]?.label || status || '-';
}

export function statusBadge(status, customLabel = null) {
  const cfg = STATUS_CONFIG[status] || { label: status || '-', tone: 'slate' };
  const cls = TONE_CLASSES[cfg.tone] || TONE_CLASSES.slate;
  const dot = TONE_DOTS[cfg.tone] || TONE_DOTS.slate;
  return `<span class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${cls}"><span class="w-1.5 h-1.5 rounded-full shrink-0 ${dot}"></span>${escapeHtml(
    customLabel || cfg.label
  )}</span>`;
}

export function badge(text, tone = 'slate') {
  const cls = TONE_CLASSES[tone] || TONE_CLASSES.slate;
  return `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${cls}">${escapeHtml(
    text
  )}</span>`;
}

export const DOC_TYPE_LABELS = {
  USED_APPRAISAL: 'ใบประเมินรับซื้อมือ 2 (ใบที่ 1)',
  NEW_BIKE_PO: 'ใบสั่งซื้อรถใหม่ (PO)',
  PARTS_PO: 'ใบสั่งซื้ออะไหล่/ชุดแต่ง (PO)',
  NEW_PDI: 'PDI รถใหม่ (ใบที่ 2)',
  USED_RECON: 'เก็บงานรถมือ 2 (ใบที่ 2)',
  ACCESSORY_INSTALL: 'ติดตั้งชุดแต่งพ่วง (ใบที่ 2)',
  TAX_INV_RECEIPT: 'ใบกำกับภาษี / ใบเสร็จรับเงิน',
  PAYMENT_VOUCHER: 'ใบสำคัญจ่าย (PV)',
  AR_FINANCE: 'ลูกหนี้ไฟแนนซ์ (AR)',
  AP_SUPPLIER: 'เจ้าหนี้คู่ค้า (AP)',
  AR_CLAIM: 'ลูกหนี้งานเคลม (AR Claim)',
  CREDIT_NOTE: 'ใบลดหนี้ (CN)',
  REPAIR: 'งานซ่อม',
  TUNING: 'งานแต่งรถ',
  CLAIM: 'งานเคลม',
  ACCESSORY: 'ชุดแต่ง',
  PART: 'อะไหล่ทั่วไป',
  CARE: 'ผลิตภัณฑ์ดูแลรถ',
  CASH: 'เงินสด',
  FINANCE: 'ผ่อนไฟแนนซ์',
  NEW: 'มือ 1',
  USED: 'มือ 2',
  INCLUSIVE: 'รวม VAT 7%',
  EXCLUSIVE: 'แยก VAT 7%',
  USED_MARGIN: 'VAT รถมือ 2 (ส่วนต่าง)',
  NO_VAT: 'ไม่มี VAT',
};

export const PAYMENT_METHOD_LABELS = {
  CASH: 'เงินสด',
  TRANSFER: 'โอนเงินธนาคาร',
  QR: 'สแกน QR PromptPay',
  CARD: 'บัตรเครดิต/เดบิต',
  CHEQUE: 'เช็คธนาคาร',
};

export const PAYMENT_TYPE_LABELS = {
  BOOKING: 'เงินจองรถ',
  DOWN: 'เงินดาวน์',
  CASH: 'ชำระเงินสด',
  FINANCE_PAYOUT: 'ไฟแนนซ์โอนจ่าย',
};

export const BUCKET_LABELS = {
  SELLABLE: 'คลังพร้อมขาย',
  CLAIM: 'คลังเคลม',
  DAMAGED: 'คลังชำรุด',
};

export const MOVEMENT_TYPE_LABELS = {
  PO_IN: 'รับเข้าตาม PO',
  POS_OUT: 'ขายหน้าร้าน POS',
  VEHICLE_PREP_OUT: 'เบิกเข้าใบเตรียมรถ (ใบที่ 2)',
  SALES_BUNDLE_OUT: 'ตัดชุดแต่งพ่วงขาย (ใบที่ 4)',
  SERVICE_JOB_OUT: 'เบิกเข้าใบงานซ่อม/แต่ง/เคลม',
  CLAIM_MOVE: 'โอนย้ายคลัง',
  AUDIT_ADJUST: 'ปรับยอดตรวจนับสต็อก',
};

export const CHECKLIST_STATUS_LABELS = {
  OK: 'ปกติ',
  REPAIR: 'ซ่อมแซม',
  REPLACE: 'เปลี่ยนใหม่',
};

export const SUPPLIER_CATEGORY_LABELS = {
  BIKE_DEALER: 'ดีลเลอร์รถใหม่',
  PARTS: 'ผู้จำหน่ายอะไหล่/ชุดแต่ง',
  USED_SELLER: 'ผู้ค้ารถมือ 2',
};

export const CLAIM_CATEGORY_LABELS = {
  NONE: '-',
  OEM_HONDA_YAMAHA: 'เคลมศูนย์ (Honda/Yamaha)',
  INSURANCE: 'เคลมบริษัทประกันภัย',
  SHOP_WARRANTY: 'รับประกันร้าน BW MOTOR',
};

export const SERVICE_CATEGORY_LABELS = {
  MAINTENANCE: 'บำรุงรักษา / เช็กระยะ',
  REPAIR: 'งานซ่อมเครื่อง / ช่วงล่าง / ไฟ',
  TUNING: 'งานแต่ง / ติดตั้งชุดแต่ง',
  CARE: 'ล้าง / เคลือบสี / ดูแลรถ',
  CLAIM: 'งานเคลม',
  OTHER: 'บริการอื่นๆ',
};

export const PART_REQ_STATUS_LABELS = {
  PENDING: 'รอฝ่ายสต็อกจ่ายอะไหล่',
  ISSUED: 'จ่ายอะไหล่แล้ว (ตัดสต็อก)',
  REJECTED: 'ปฏิเสธใบเบิก',
  CANCELLED: 'ยกเลิกใบเบิก',
};

export const PART_REQ_REF_LABELS = {
  SERVICE_JOB: 'ใบงานช่าง (JOB)',
  VEHICLE_PREP: 'ใบเตรียมรถ (ใบที่ 2)',
  GENERAL: 'เบิกใช้งานแผนกช่าง',
};

// รายชื่อครบ 77 จังหวัด + เบตง (รวม 78 ป้ายทะเบียนตามกรมการขนส่งทางบก)
export const THAI_PROVINCES = [
  'กรุงเทพมหานคร',
  'กระบี่',
  'กาญจนบุรี',
  'กาฬสินธุ์',
  'กำแพงเพชร',
  'ขอนแก่น',
  'จันทบุรี',
  'ฉะเชิงเทรา',
  'ชลบุรี',
  'ชัยนาท',
  'ชัยภูมิ',
  'ชุมพร',
  'เชียงราย',
  'เชียงใหม่',
  'ตรัง',
  'ตราด',
  'ตาก',
  'นครนายก',
  'นครปฐม',
  'นครพนม',
  'นครราชสีมา',
  'นครศรีธรรมราช',
  'นครสวรรค์',
  'นนทบุรี',
  'นราธิวาส',
  'น่าน',
  'บึงกาฬ',
  'บุรีรัมย์',
  'เบตง',
  'ปทุมธานี',
  'ประจวบคีรีขันธ์',
  'ปราจีนบุรี',
  'ปัตตานี',
  'พระนครศรีอยุธยา',
  'พะเยา',
  'พังงา',
  'พัทลุง',
  'พิจิตร',
  'พิษณุโลก',
  'เพชรบุรี',
  'เพชรบูรณ์',
  'แพร่',
  'ภูเก็ต',
  'มหาสารคาม',
  'มุกดาหาร',
  'แม่ฮ่องสอน',
  'ยโสธร',
  'ยะลา',
  'ร้อยเอ็ด',
  'ระนอง',
  'ระยอง',
  'ราชบุรี',
  'ลพบุรี',
  'ลำปาง',
  'ลำพูน',
  'เลย',
  'ศรีสะเกษ',
  'สกลนคร',
  'สงขลา',
  'สตูล',
  'สมุทรปราการ',
  'สมุทรสงคราม',
  'สมุทรสาคร',
  'สระแก้ว',
  'สระบุรี',
  'สิงห์บุรี',
  'สุโขทัย',
  'สุพรรณบุรี',
  'สุราษฎร์ธานี',
  'สุรินทร์',
  'หนองคาย',
  'หนองบัวลำภู',
  'อ่างทอง',
  'อำนาจเจริญ',
  'อุดรธานี',
  'อุตรดิตถ์',
  'อุทัยธานี',
  'อุบลราชธานี',
];

export function openPrintWindow(type, id = '', extraParams = '') {
  const qs = [`type=${encodeURIComponent(type)}`];
  if (id !== undefined && id !== null && String(id) !== '') {
    qs.push(`id=${encodeURIComponent(id)}`);
  }
  if (extraParams) qs.push(extraParams);
  window.open(`/print.html?${qs.join('&')}`, '_blank', 'noopener');
}

// Thai Baht Text (used in A4 print views and settlement summaries)
const THAI_NUMS = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
const THAI_POS = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน', 'ล้าน'];

function readSection(s) {
  let out = '';
  const len = s.length;
  for (let i = 0; i < len; i += 1) {
    const d = parseInt(s[i], 10);
    const p = len - i - 1;
    if (d === 0) continue;
    if (p === 0 && d === 1 && len > 1) out += 'เอ็ด';
    else if (p === 1 && d === 2) out += 'ยี่สิบ';
    else if (p === 1 && d === 1) out += 'สิบ';
    else out += THAI_NUMS[d] + THAI_POS[p];
  }
  return out;
}

function readInt(n) {
  if (n === 0) return 'ศูนย์';
  const str = String(n);
  const chunks = [];
  for (let i = str.length; i > 0; i -= 6) chunks.unshift(str.slice(Math.max(0, i - 6), i));
  let out = '';
  for (let idx = 0; idx < chunks.length; idx += 1) {
    const t = readSection(chunks[idx]);
    const isLast = idx === chunks.length - 1;
    if (t) {
      out += isLast ? t : `${t}ล้าน`;
    } else if (!isLast && out) {
      out += 'ล้าน';
    }
  }
  return out;
}

export function bahtText(amount) {
  const num = Number(amount);
  if (Number.isNaN(num)) return 'ศูนย์บาทถ้วน';
  const neg = num < 0;
  const [intStr, decStr] = Math.abs(num).toFixed(2).split('.');
  const i = parseInt(intStr, 10);
  const d = parseInt(decStr, 10);
  if (i === 0 && d === 0) return 'ศูนย์บาทถ้วน';
  let out = '';
  if (i > 0) out += `${readInt(i)}บาท`;
  out += d === 0 ? 'ถ้วน' : `${readInt(d)}สตางค์`;
  return neg ? `ลบ${out}` : out;
}
