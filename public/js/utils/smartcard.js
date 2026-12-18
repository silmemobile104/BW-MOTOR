import { api } from '../api.js';
import { escapeHtml } from './format.js';
import { toast, openModal, refreshIcons } from './ui.js';

export const DEFAULT_SMARTCARD_AGENT_URL = 'http://localhost:3001';

export const REFERRAL_SOURCES = [
  'พนักงานแนะนำ',
  'TIKTOK',
  'FACEBOOK',
  'INSTAGRAMS',
  'คนรู้จักแนะนำ',
  'เคยซื้อแล้ว',
  'อื่นๆ',
];

const REFERRAL_DETAIL_SOURCES = new Set(['พนักงานแนะนำ', 'คนรู้จักแนะนำ', 'อื่นๆ']);

export function getSmartCardAgentUrl() {
  try {
    const custom = localStorage.getItem('bw_smartcard_url');
    return (custom || DEFAULT_SMARTCARD_AGENT_URL).replace(/\/+$/, '');
  } catch {
    return DEFAULT_SMARTCARD_AGENT_URL;
  }
}

export function formatThaiId(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length !== 13) return String(raw || '');
  return `${digits.slice(0, 1)}-${digits.slice(1, 5)}-${digits.slice(5, 10)}-${digits.slice(10, 12)}-${digits.slice(12)}`;
}

export function formatThaiBeDate(isoYmd) {
  if (!isoYmd || !/^\d{4}-\d{2}-\d{2}$/.test(isoYmd)) return isoYmd || '-';
  const [y, m, d] = isoYmd.split('-').map(Number);
  const months = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  if (!months[m - 1]) return isoYmd;
  return `${d} ${months[m - 1]} ${y + 543}`;
}

export function calcAgeFromIso(isoYmd) {
  if (!isoYmd || !/^\d{4}-\d{2}-\d{2}$/.test(isoYmd)) return null;
  const [y, m, d] = isoYmd.split('-').map(Number);
  const now = new Date();
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) {
    age -= 1;
  }
  return age >= 0 && age <= 130 ? age : null;
}

export function isCardExpired(isoYmd) {
  if (!isoYmd || !/^\d{4}-\d{2}-\d{2}$/.test(isoYmd)) return false;
  // Permanent Thai ID cards (ตลอดชีพ) sometimes report year 9999 or 2999
  const year = Number(isoYmd.slice(0, 4));
  if (year >= 2500) return false;
  const todayIso = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return isoYmd < todayIso;
}

export function parseThaiAddress(rawAddress = '') {
  const out = {
    houseNo: '',
    moo: '',
    soi: '',
    road: '',
    subDistrict: '',
    district: '',
    province: '',
  };
  const str = String(rawAddress || '')
    .replace(/\s+/g, ' ')
    .replace(/\b\d{5}\b/g, '')
    .trim();
  if (!str) return out;

  const houseMatch = str.match(/^(?:บ้านเลขที่\s*|เลขที่\s*)?([0-9]+(?:\/[0-9A-Za-z-]+)?)/);
  if (houseMatch) out.houseNo = houseMatch[1].trim();

  const mooMatch = str.match(/(?:หมู่ที่|หมู่|ม\.)\s*([0-9]+)/);
  if (mooMatch) out.moo = mooMatch[1].trim();

  const soiMatch = str.match(
    /(?:ตรอก\/ซอย|ตรอก|ซอย|ซ\.)\s*([^\s,]+(?:\s+[^\s,]+)?)(?=\s+(?:ถนน|ถ\.|แขวง|ตำบล|ต\.|เขต|อำเภอ|อ\.|จังหวัด|จ\.|กรุงเทพ)|$)/
  );
  if (soiMatch) out.soi = soiMatch[1].trim();

  const roadMatch = str.match(
    /(?:ถนน|ถ\.)\s*([^\s,]+(?:\s+[^\s,]+)?)(?=\s+(?:แขวง|ตำบล|ต\.|เขต|อำเภอ|อ\.|จังหวัด|จ\.|กรุงเทพ)|$)/
  );
  if (roadMatch) out.road = roadMatch[1].trim();

  const subMatch = str.match(/(?:แขวง|ตำบล|ต\.)\s*([^\s,]+)/);
  if (subMatch) out.subDistrict = subMatch[1].trim();

  const distMatch = str.match(/(?:เขต|อำเภอ|อ\.)\s*([^\s,]+)/);
  if (distMatch) out.district = distMatch[1].trim();

  const provMatch = str.match(/(?:จังหวัด|จ\.)\s*([^\s,]+)/);
  if (provMatch) {
    out.province = provMatch[1].trim();
  } else if (/กรุงเทพมหานคร|กรุงเทพฯ|กทม\.?/.test(str)) {
    out.province = 'กรุงเทพมหานคร';
  }

  return out;
}

function normalizeCardData(raw = {}) {
  const citizenId = String(raw.citizenId || '').replace(/\s+/g, '').trim();
  const prefix = String(raw.prefix || '').trim();
  const firstName = String(raw.firstName || '').trim();
  const lastName = String(raw.lastName || '').trim();
  const nameWithoutPrefix = `${firstName}${lastName ? ' ' + lastName : ''}`.replace(/\s+/g, ' ').trim();
  const fullName = `${prefix}${nameWithoutPrefix}`.replace(/\s+/g, ' ').trim();
  const fullNameEn = `${String(raw.firstNameEn || '').trim()} ${String(raw.lastNameEn || '').trim()}`
    .replace(/\s+/g, ' ')
    .trim();
  const address = String(raw.address || '').replace(/\s+/g, ' ').trim();
  const addressDetail = parseThaiAddress(address);
  const birthdate = String(raw.birthdate || '').trim();
  const age = calcAgeFromIso(birthdate);
  const gender = ['ชาย', 'หญิง', 'ไม่ระบุ'].includes(raw.gender) ? raw.gender : '';

  return {
    citizenId,
    prefix,
    firstName,
    lastName,
    nameWithoutPrefix,
    fullName,
    fullNameEn,
    birthdate,
    age,
    nationality: 'ไทย',
    gender,
    address,
    addressDetail,
    idCardIssuedBy: String(raw.issuer || raw.issuedBy || raw.idCardIssuedBy || '').trim(),
    cardIssueDate: String(raw.issueDate || '').trim(),
    cardExpiryDate: String(raw.expiryDate || '').trim(),
    photo: typeof raw.photo === 'string' && raw.photo.startsWith('data:image/') ? raw.photo : '',
  };
}

/**
 * อ่านข้อมูลบัตรประชาชนจากโปรแกรม SmileCare Smart Card Agent (http://localhost:3001/api/read-card)
 * - ใช้ Timeout 12 วินาที (รองรับการอ่านรูปถ่าย 20 chunks บนเครื่องอ่าน PCSC)
 * - ลองอ่านซ้ำอัตโนมัติ 1 ครั้งหากเจอสัญญาณขาดหายหรือชนรอบ poll ของ Agent
 */
export async function readThaiIdCard({ timeoutMs = 12000, retries = 1 } = {}) {
  const baseUrl = getSmartCardAgentUrl();
  let lastError = null;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(`${baseUrl}/api/read-card`, {
        method: 'GET',
        mode: 'cors',
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timer);

      let payload = null;
      try {
        payload = await res.json();
      } catch {
        payload = null;
      }

      if (res.ok && payload?.success && payload?.data) {
        const card = normalizeCardData(payload.data);
        if (!card.citizenId && !card.fullName) {
          throw new Error('อ่านข้อมูลจากบัตรไม่ครบถ้วน กรุณาถอดแล้วเสียบบัตรใหม่อีกครั้ง');
        }
        return card;
      }

      if (res.status === 404) {
        throw new Error(
          payload?.message || 'ไม่พบบัตรประชาชนในเครื่องอ่าน กรุณาเสียบบัตรประชาชนให้สนิทแล้วลองใหม่'
        );
      }

      // 500 or transient card-read error: retry once before failing
      lastError = new Error(payload?.message || 'เกิดข้อผิดพลาดในการอ่านบัตรประชาชน กรุณาลองใหม่อีกครั้ง');
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      throw lastError;
    } catch (err) {
      clearTimeout(timer);

      if (err?.name === 'AbortError') {
        lastError = new Error(
          'หมดเวลาอ่านบัตรประชาชน กรุณาตรวจสอบว่าเสียบบัตรสนิทและห้ามดึงบัตรออกจนกว่าจะโหลดเสร็จ'
        );
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 500));
          continue;
        }
        throw lastError;
      }

      // Network / Agent offline error
      if (err instanceof TypeError || /Failed to fetch|NetworkError|Load failed/i.test(String(err?.message || ''))) {
        throw new Error(
          `ไม่สามารถเชื่อมต่อโปรแกรมอ่านบัตรได้ (${baseUrl}) กรุณาเปิดโปรแกรม SmileCare Smart Card Agent (Run_Agent.bat) บนเครื่องนี้ก่อนใช้งานครับ`
        );
      }

      throw err;
    }
  }

  throw lastError || new Error('ไม่สามารถอ่านบัตรประชาชนได้');
}

/**
 * เปิด Modal เพิ่ม/แก้ไขข้อมูลลูกค้า พร้อมปุ่ม "อ่านบัตรประชาชน (Smart Card)"
 * รองรับทั้งหน้าข้อมูลหลัก (masters.js) และหน้าเพิ่มลูกค้าด่วนใน Sales / Service Jobs / POS
 *
 * @param {object} options
 * @param {object|null} options.customer - ข้อมูลลูกค้าเดิม (กรณีแก้ไข)
 * @param {function} options.onSaved - callback(savedCustomer, isEdit) หลังบันทึกสำเร็จ
 * @param {function|null} options.onSelectExisting - callback(existingCustomer) เมื่อพบเลขบัตรเดิมและผู้ใช้เลือกใช้ลูกค้าเดิมทันที
 */
export function openCustomerFormModal({ customer = null, onSaved = null, onSelectExisting = null } = {}) {
  let editingCustomer = customer;
  const isInitialEdit = Boolean(customer);

  openModal({
    title: isInitialEdit ? `แก้ไขข้อมูลลูกค้า — ${customer.fullName}` : 'เพิ่มข้อมูลลูกค้าใหม่ (รองรับอ่านบัตรประชาชน)',
    subtitle: 'เสียบบัตรประชาชนที่เครื่องอ่านแล้วกด "อ่านบัตรประชาชน" เพื่อกรอกชื่อ-เลขบัตร-ที่อยู่อัตโนมัติ',
    size: 'lg',
    bodyHtml: `
      <div class="space-y-4 text-sm">
        <!-- Smart Card Reader Bar -->
        <div class="rounded-xl border border-blue-200 bg-gradient-to-r from-blue-50/90 to-slate-50 p-3.5 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <div class="flex items-center gap-2.5">
              <div class="w-9 h-9 rounded-lg bg-[#1D4ED8] text-white flex items-center justify-center shrink-0 shadow-sm">
                <i data-lucide="credit-card" class="w-5 h-5"></i>
              </div>
              <div>
                <div class="font-display font-semibold text-slate-900 text-sm">อ่านข้อมูลจากบัตรประชาชน (Smart Card)</div>
                <div id="sc-status-text" class="text-xs text-slate-500">เชื่อมต่อเครื่องอ่านบัตรผ่าน ${escapeHtml(getSmartCardAgentUrl())}</div>
              </div>
            </div>
            <button type="button" id="btn-read-smartcard" class="btn-primary">
              <i data-lucide="scan-line" class="w-4 h-4"></i>
              <span>อ่านบัตรประชาชน</span>
            </button>
          </div>

          <!-- Card Preview (Portrait photo preview only — NOT saved to DB) -->
          <div id="sc-preview-box" class="hidden rounded-lg bg-white border border-blue-200 p-3 flex flex-wrap sm:flex-nowrap items-start gap-3.5 shadow-sm">
            <div id="sc-photo-wrap" class="w-20 h-24 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
              <i data-lucide="user" class="w-8 h-8 text-slate-300"></i>
            </div>
            <div class="flex-1 min-w-0 space-y-1 text-xs">
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div id="sc-prev-name" class="font-display font-bold text-sm text-slate-900 truncate"></div>
                <span id="sc-prev-expiry-badge" class="px-2 py-0.5 rounded-full text-[11px] font-semibold"></span>
              </div>
              <div id="sc-prev-en" class="text-slate-500"></div>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-0.5 pt-0.5 text-slate-700 tabular-nums">
                <div>เลขบัตร: <strong id="sc-prev-cid"></strong></div>
                <div>เพศ / วันเกิด: <strong id="sc-prev-birth"></strong></div>
              </div>
              <div class="text-[11px] text-slate-400 pt-0.5">* รูปถ่ายหน้าบัตรแสดงเพื่อตรวจสอบตัวตนชั่วคราวเท่านั้น (ไม่ได้บันทึกไฟล์รูปลงฐานข้อมูล)</div>
            </div>
          </div>

          <!-- Duplicate Citizen ID Notice -->
          <div id="sc-dup-box" class="hidden rounded-lg bg-amber-50 border border-amber-300 p-3 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
            <div id="sc-dup-text" class="leading-relaxed"></div>
            <div class="flex flex-wrap gap-1.5" id="sc-dup-actions"></div>
          </div>
        </div>

        <!-- Customer Form -->
        <form id="cust-smart-form" class="space-y-3.5">
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div class="sm:col-span-2">
              <label class="form-label">ชื่อ-นามสกุล / ชื่อนิติบุคคล *</label>
              <input name="fullName" required value="${escapeHtml(customer?.fullName || '')}" class="input-field" placeholder="เช่น นายสมชาย ใจดี หรือ บริษัท..." />
            </div>
            <div>
              <label class="form-label">ประเภทลูกค้า</label>
              <select name="customerType" class="input-field">
                <option value="INDIVIDUAL" ${(customer?.customerType || 'INDIVIDUAL') === 'INDIVIDUAL' ? 'selected' : ''}>บุคคลธรรมดา</option>
                <option value="COMPANY" ${customer?.customerType === 'COMPANY' ? 'selected' : ''}>นิติบุคคล</option>
              </select>
            </div>
            <div>
              <label class="form-label">เลขบัตรประชาชน 13 หลัก / เลขผู้เสียภาษี *</label>
              <input name="idCardOrTaxId" required value="${escapeHtml(customer?.idCardOrTaxId || '')}" class="input-field tabular-nums" placeholder="1234567890123" />
            </div>
            <div>
              <label class="form-label">เบอร์โทรศัพท์ติดต่อ *</label>
              <input name="phone" required value="${escapeHtml(customer?.phone || '')}" class="input-field tabular-nums" placeholder="08x-xxx-xxxx" />
            </div>
            <div>
              <label class="form-label">ชื่อ-นามสกุลภาษาอังกฤษ (จากบัตร)</label>
              <input name="fullNameEn" value="${escapeHtml(customer?.fullNameEn || '')}" class="input-field" placeholder="Somchai Jaidee" />
            </div>
            <div>
              <label class="form-label">รู้จักร้านจากช่องทางไหน</label>
              <select id="sc-referral-source" name="referralSource" class="input-field">
                <option value="" ${!customer?.referralSource ? 'selected' : ''}>-- เลือกช่องทางที่รู้จัก --</option>
                ${REFERRAL_SOURCES.map(
                  (src) =>
                    `<option value="${escapeHtml(src)}" ${customer?.referralSource === src ? 'selected' : ''}>${escapeHtml(src)}</option>`
                ).join('')}
              </select>
            </div>
            <div id="sc-referral-note-wrap" class="${REFERRAL_DETAIL_SOURCES.has(customer?.referralSource) ? '' : 'hidden'}">
              <label class="form-label">รายละเอียดผู้แนะนำ / ช่องทางเพิ่มเติม</label>
              <input name="referralNote" value="${escapeHtml(customer?.referralNote || '')}" class="input-field" placeholder="เช่น ชื่อพนักงาน, ชื่อเพื่อน หรือระบุช่องทางอื่น..." />
            </div>
            <div class="sm:col-span-2">
              <label class="form-label">ที่อยู่ตามบัตรประชาชน / ที่อยู่จัดส่งเอกสาร</label>
              <textarea name="address" rows="2" class="input-field" placeholder="บ้านเลขที่ หมู่ ถนน ตำบล/แขวง อำเภอ/เขต จังหวัด">${escapeHtml(customer?.address || '')}</textarea>
            </div>
          </div>

          <!-- Additional Thai ID Metadata -->
          <div class="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2.5">
            <div class="text-xs font-semibold text-slate-600">ข้อมูลเพิ่มเติมจากบัตรประชาชน (ไม่บังคับ)</div>
            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label class="form-label text-xs">เพศ</label>
                <select name="gender" class="input-field text-xs">
                  <option value="" ${!customer?.gender ? 'selected' : ''}>- ไม่ระบุ -</option>
                  <option value="ชาย" ${customer?.gender === 'ชาย' ? 'selected' : ''}>ชาย</option>
                  <option value="หญิง" ${customer?.gender === 'หญิง' ? 'selected' : ''}>หญิง</option>
                  <option value="ไม่ระบุ" ${customer?.gender === 'ไม่ระบุ' ? 'selected' : ''}>ไม่ระบุ</option>
                </select>
              </div>
              <div>
                <label class="form-label text-xs">วันเกิด (ค.ศ.)</label>
                <input type="date" name="birthdate" value="${escapeHtml(customer?.birthdate || '')}" class="input-field text-xs tabular-nums" />
              </div>
              <div>
                <label class="form-label text-xs">วันออกบัตร</label>
                <input type="date" name="cardIssueDate" value="${escapeHtml(customer?.cardIssueDate || '')}" class="input-field text-xs tabular-nums" />
              </div>
              <div>
                <label class="form-label text-xs">วันหมดอายุบัตร</label>
                <input type="date" name="cardExpiryDate" value="${escapeHtml(customer?.cardExpiryDate || '')}" class="input-field text-xs tabular-nums" />
              </div>
            </div>
            <div>
              <label class="form-label text-xs">หมายเหตุเพิ่มเติม</label>
              <input name="note" value="${escapeHtml(customer?.note || '')}" class="input-field text-xs" placeholder="เช่น ลูกค้าเก่า, ที่อยู่ปัจจุบันต่างจากทะเบียนบ้าน" />
            </div>
          </div>
        </form>
      </div>
    `,
    footerHtml: `
      <button type="button" data-close-modal class="btn-secondary">ยกเลิก</button>
      <button type="submit" form="cust-smart-form" id="btn-save-cust-smart" class="btn-primary">
        ${isInitialEdit ? 'บันทึกการแก้ไขลูกค้า' : 'บันทึกข้อมูลลูกค้า'}
      </button>
    `,
    onMount(ov, close) {
      const form = ov.querySelector('#cust-smart-form');
      const readBtn = ov.querySelector('#btn-read-smartcard');
      const statusText = ov.querySelector('#sc-status-text');
      const previewBox = ov.querySelector('#sc-preview-box');
      const photoWrap = ov.querySelector('#sc-photo-wrap');
      const dupBox = ov.querySelector('#sc-dup-box');
      const dupText = ov.querySelector('#sc-dup-text');
      const dupActions = ov.querySelector('#sc-dup-actions');
      const saveBtn = ov.querySelector('#btn-save-cust-smart');
      const refSel = ov.querySelector('#sc-referral-source');
      const refNoteWrap = ov.querySelector('#sc-referral-note-wrap');

      function syncReferralNoteVisibility() {
        if (!refSel || !refNoteWrap) return;
        const show = REFERRAL_DETAIL_SOURCES.has(refSel.value);
        refNoteWrap.classList.toggle('hidden', !show);
      }
      refSel?.addEventListener('change', syncReferralNoteVisibility);
      syncReferralNoteVisibility();

      function setField(name, value) {
        const el = form.querySelector(`[name="${name}"]`);
        if (el && value !== undefined && value !== null) {
          el.value = value;
        }
      }

      readBtn.addEventListener('click', async () => {
        readBtn.disabled = true;
        readBtn.innerHTML = `<span class="inline-block w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin"></span><span>กำลังอ่านบัตร... ห้ามดึงบัตรออก</span>`;
        statusText.textContent = 'กำลังอ่านข้อมูลและรูปถ่ายจากชิปบัตรประชาชน (ประมาณ 2-4 วินาที)...';
        statusText.className = 'text-xs text-[#1D4ED8] font-medium';
        dupBox.classList.add('hidden');

        try {
          const card = await readThaiIdCard();

          // Auto-fill form fields
          setField('customerType', 'INDIVIDUAL');
          if (card.fullName) setField('fullName', card.fullName);
          if (card.citizenId) setField('idCardOrTaxId', card.citizenId);
          if (card.address) setField('address', card.address);
          if (card.fullNameEn) setField('fullNameEn', card.fullNameEn);
          if (card.gender) setField('gender', card.gender);
          if (card.birthdate) setField('birthdate', card.birthdate);
          if (card.cardIssueDate) setField('cardIssueDate', card.cardIssueDate);
          if (card.cardExpiryDate) setField('cardExpiryDate', card.cardExpiryDate);

          // Render temporary ID card preview (portrait photo stays in browser memory only)
          if (card.photo) {
            photoWrap.innerHTML = `<img src="${card.photo}" alt="รูปถ่ายบัตรประชาชน" class="w-full h-full object-cover" />`;
          } else {
            photoWrap.innerHTML = `<i data-lucide="user" class="w-8 h-8 text-slate-300"></i>`;
          }
          ov.querySelector('#sc-prev-name').textContent = card.fullName || '-';
          ov.querySelector('#sc-prev-en').textContent = card.fullNameEn || '';
          ov.querySelector('#sc-prev-cid').textContent = formatThaiId(card.citizenId) || '-';

          const age = calcAgeFromIso(card.birthdate);
          ov.querySelector('#sc-prev-birth').textContent = `${card.gender || '-'} • ${formatThaiBeDate(card.birthdate)}${age !== null ? ` (${age} ปี)` : ''}`;

          const expBadge = ov.querySelector('#sc-prev-expiry-badge');
          if (card.cardExpiryDate) {
            const expired = isCardExpired(card.cardExpiryDate);
            expBadge.textContent = expired
              ? `บัตรหมดอายุ (${formatThaiBeDate(card.cardExpiryDate)})`
              : `หมดอายุ ${formatThaiBeDate(card.cardExpiryDate)}`;
            expBadge.className = expired
              ? 'px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-100 text-rose-700 border border-rose-200'
              : 'px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-700 border border-emerald-200';
          } else {
            expBadge.textContent = 'อ่านบัตรสำเร็จ';
            expBadge.className = 'px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-700';
          }
          previewBox.classList.remove('hidden');

          statusText.textContent = 'อ่านบัตรประชาชนสำเร็จ — สามารถดึงบัตรออกได้แล้ว และกรุณากรอกเบอร์โทรศัพท์ลูกค้า';
          statusText.className = 'text-xs text-emerald-700 font-semibold';
          toast('อ่านข้อมูลบัตรประชาชนสำเร็จ กรุณาตรวจสอบและกรอกเบอร์โทรศัพท์', 'success');

          // Check if citizenId already exists in DB (when adding a new customer)
          if (!editingCustomer && card.citizenId) {
            try {
              const existRes = await api.get('/api/customers', { search: card.citizenId, limit: 5 });
              const matched = (existRes.data || []).find(
                (x) => String(x.idCardOrTaxId || '').replace(/\D/g, '') === card.citizenId.replace(/\D/g, '')
              );
              if (matched) {
                dupText.innerHTML = `<strong>พบข้อมูลลูกค้าเดิมในระบบแล้ว:</strong> ${escapeHtml(matched.fullName)} • โทร. <span class="tabular-nums font-semibold">${escapeHtml(matched.phone)}</span>`;
                dupActions.innerHTML = `
                  ${typeof onSelectExisting === 'function' ? `<button type="button" id="sc-use-existing" class="btn-emerald btn-sm">เลือกลูกค้าเดิมนี้เลย</button>` : ''}
                  <button type="button" id="sc-switch-update" class="btn-secondary btn-sm">อัปเดตข้อมูลลูกค้าเดิมตามบัตรใหม่</button>
                `;
                dupBox.classList.remove('hidden');

                ov.querySelector('#sc-use-existing')?.addEventListener('click', () => {
                  onSelectExisting(matched);
                  close();
                });
                ov.querySelector('#sc-switch-update')?.addEventListener('click', () => {
                  editingCustomer = matched;
                  if (!form.querySelector('[name="phone"]').value.trim() && matched.phone) {
                    setField('phone', matched.phone);
                  }
                  if (!form.querySelector('[name="note"]').value.trim() && matched.note) {
                    setField('note', matched.note);
                  }
                  if (!form.querySelector('[name="referralSource"]').value && matched.referralSource) {
                    setField('referralSource', matched.referralSource);
                    syncReferralNoteVisibility();
                  }
                  if (!form.querySelector('[name="referralNote"]').value.trim() && matched.referralNote) {
                    setField('referralNote', matched.referralNote);
                  }
                  saveBtn.textContent = 'อัปเดตข้อมูลลูกค้าเดิม';
                  dupBox.classList.add('hidden');
                  toast(`สลับเป็นโหมดอัปเดตข้อมูลเดิมของ ${matched.fullName}`, 'info');
                });
              }
            } catch {
              // Ignore lookup errors silently
            }
          }

          // Focus phone field if empty so staff can type phone immediately
          const phoneInput = form.querySelector('[name="phone"]');
          if (phoneInput && !phoneInput.value.trim()) {
            phoneInput.focus();
          }
        } catch (err) {
          statusText.textContent = err.message || 'ไม่สามารถอ่านบัตรประชาชนได้';
          statusText.className = 'text-xs text-rose-700 font-medium';
          toast(err.message || 'ไม่สามารถอ่านบัตรประชาชนได้', 'error');
        } finally {
          readBtn.disabled = false;
          readBtn.innerHTML = `<i data-lucide="scan-line" class="w-4 h-4"></i><span>อ่านบัตรประชาชน</span>`;
          refreshIcons();
        }
      });

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const payload = {
          fullName: String(fd.get('fullName') || '').trim(),
          customerType: fd.get('customerType') || 'INDIVIDUAL',
          idCardOrTaxId: String(fd.get('idCardOrTaxId') || '').trim(),
          phone: String(fd.get('phone') || '').trim(),
          address: String(fd.get('address') || '').trim(),
          referralSource: String(fd.get('referralSource') || '').trim(),
          referralNote: REFERRAL_DETAIL_SOURCES.has(String(fd.get('referralSource') || '').trim())
            ? String(fd.get('referralNote') || '').trim()
            : '',
          fullNameEn: String(fd.get('fullNameEn') || '').trim(),
          gender: fd.get('gender') || '',
          birthdate: String(fd.get('birthdate') || '').trim(),
          cardIssueDate: String(fd.get('cardIssueDate') || '').trim(),
          cardExpiryDate: String(fd.get('cardExpiryDate') || '').trim(),
          note: String(fd.get('note') || '').trim(),
        };

        saveBtn.disabled = true;
        try {
          const isEditNow = Boolean(editingCustomer?._id);
          const r = isEditNow
            ? await api.put(`/api/customers/${editingCustomer._id}`, payload)
            : await api.post('/api/customers', payload);
          toast(r.message);
          close();
          if (typeof onSaved === 'function') {
            await onSaved(r.data, isEditNow);
          }
        } catch (err) {
          toast(err.message, 'error');
          saveBtn.disabled = false;
        }
      });

      refreshIcons();
    },
  });
}
