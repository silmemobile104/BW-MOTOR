const mongoose = require('mongoose');
const Vehicle = require('../models/Vehicle');
const PurchaseAppraisal = require('../models/PurchaseAppraisal');
const VehiclePrep = require('../models/VehiclePrep');
const SalesDeal = require('../models/SalesDeal');
const Delivery = require('../models/Delivery');
const ServiceJob = require('../models/ServiceJob');
const PartRequisition = require('../models/PartRequisition');
const AccountingDoc = require('../models/AccountingDoc');
const StockMovement = require('../models/StockMovement');
const Product = require('../models/Product');
const Customer = require('../models/Customer');
const JournalEntry = require('../models/JournalEntry');
const Setting = require('../models/Setting');
const { ROLES, DEFAULT_SHOP_PROFILE } = require('../config/constants');
const { getAllowedMenusForRole } = require('../services/permissionService');
const { isLedgerActive, getThailandDateStr, parseThailandDateStart } = require('../services/ledgerService');
const { evaluateDeliveryLocks } = require('./deliveryController');
const { sanitizeForRole, isCostRestricted } = require('../utils/sanitize');
const { round2 } = require('../utils/finance');
const { createError } = require('../middlewares/errorHandler');

function escapeRegex(str) {
  return String(str || '')
    .trim()
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function vehicleTitle(v) {
  if (!v) return 'รถจักรยานยนต์';
  const parts = [v.brand, v.modelSnapshot?.modelName || v.modelName, v.modelSnapshot?.subModel || v.subModel]
    .filter(Boolean)
    .join(' ');
  return parts || 'รถจักรยานยนต์';
}

function vehicleMeta(v) {
  if (!v) return '';
  const bits = [];
  if (v.licensePlate) bits.push(`ทะเบียน ${v.licensePlate}`);
  if (v.vin) bits.push(`VIN ...${String(v.vin).slice(-6)}`);
  if (v.color) bits.push(v.color);
  return bits.join(' • ');
}

function daysSince(dateVal) {
  if (!dateVal) return 0;
  return Math.max(0, Math.floor((Date.now() - new Date(dateVal).getTime()) / 86400000));
}

function daysUntil(dateVal) {
  if (!dateVal) return null;
  return Math.ceil((new Date(dateVal).getTime() - Date.now()) / 86400000);
}

function maskPurchaseSummary(doc, restricted) {
  if (!doc) return null;
  const out = {
    _id: String(doc._id),
    docNo: doc.docNo,
    docType: doc.docType,
    approvalStatus: doc.approvalStatus,
    receivedStatus: doc.receivedStatus,
    approvedAt: doc.approvedAt || null,
    approvedByName: doc.approvedBy?.fullName || null,
    inspectedAt: doc.inspectedAt || null,
    inspectedByName: doc.inspectedBy?.fullName || null,
    createdAt: doc.createdAt || null,
    supplierName: doc.supplierId?.name || doc.sellerInfo?.name || '',
  };
  if (!restricted) {
    out.requestedBuyPrice = doc.requestedBuyPrice ?? null;
    out.totalAmount = doc.totalAmount ?? null;
  }
  return out;
}

async function computePendingApprovalCount() {
  const [p, d, s, v] = await Promise.all([
    PurchaseAppraisal.countDocuments({ approvalStatus: 'PENDING' }),
    SalesDeal.countDocuments({ status: 'ACTIVE', discountApprovalStatus: 'PENDING' }),
    StockMovement.countDocuments({ type: 'AUDIT_ADJUST', approvalStatus: 'PENDING' }),
    AccountingDoc.countDocuments({ 'voidRequest.status': 'PENDING', status: { $ne: 'VOID' } }),
  ]);
  return { purchases: p, discounts: d, stockAdjusts: s, voidRequests: v, total: p + d + s + v };
}

/**
 * GET /api/workspace/my-tasks
 * Read-only role-based Action Queue + KPI cards (max 4) + sidebar badges in 1 request.
 */
async function getMyTasks(req, res, next) {
  try {
    const role = req.user.role;
    const restricted = isCostRestricted(role);
    const allowedMenus = await getAllowedMenusForRole(role);
    const has = (m) => allowedMenus.includes(m);

    const settings = (await Setting.findOne({ key: 'SHOP_PROFILE' }).lean()) || DEFAULT_SHOP_PROFILE;
    const agingThreshold = Math.min(Number(settings.agingThresholdDays || 45), 30);
    const todayStart = parseThailandDateStart(getThailandDateStr());
    const in3Days = new Date(Date.now() + 3 * 86400000);
    const agingCutoff = new Date(Date.now() - agingThreshold * 86400000);

    const badges = {
      workspace: 0,
      approvals: 0,
      partRequisitions: 0,
      deliveries: 0,
      accounting: 0,
    };

    const [approvalCounts, pendingReqCount] = await Promise.all([
      role === ROLES.MANAGEMENT && has('approvals') ? computePendingApprovalCount() : Promise.resolve(null),
      has('part-requisitions') ? PartRequisition.countDocuments({ status: 'PENDING' }) : Promise.resolve(0),
    ]);
    if (approvalCounts) badges.approvals = approvalCounts.total;
    badges.partRequisitions = pendingReqCount;

    let kpis = [];
    let queues = [];
    let quickActions = [];

    const addAction = (menuId, label, icon, route, routeParams = {}, tone = 'secondary') => {
      if (menuId && !has(menuId)) return;
      quickActions.push({ label, icon, route, routeParams, tone });
    };

    if (role === ROLES.MANAGEMENT) {
      const [
        pendingPurchases,
        pendingDiscounts,
        pendingAdjusts,
        pendingVoids,
        agingVehicles,
        agingTotal,
        overdueArDocs,
        overdueArTotal,
        regPendingVehicles,
        regPendingTotal,
      ] = await Promise.all([
        PurchaseAppraisal.find({ approvalStatus: 'PENDING' })
          .select('docNo docType vehicleInfo sellerInfo supplierId requestedBuyPrice totalAmount createdAt')
          .populate('supplierId', 'name')
          .sort({ createdAt: -1 })
          .limit(5)
          .lean(),
        SalesDeal.find({ status: 'ACTIVE', discountApprovalStatus: 'PENDING' })
          .select('docNo discountAmount vehicleId customerId createdAt')
          .populate('vehicleId', 'vin brand modelSnapshot licensePlate color')
          .populate('customerId', 'fullName')
          .sort({ createdAt: -1 })
          .limit(5)
          .lean(),
        StockMovement.find({ type: 'AUDIT_ADJUST', approvalStatus: 'PENDING' })
          .select('docNo qtyChange bucket productId createdAt')
          .populate('productId', 'sku name unit')
          .sort({ createdAt: -1 })
          .limit(5)
          .lean(),
        AccountingDoc.find({ 'voidRequest.status': 'PENDING', status: { $ne: 'VOID' } })
          .select('docNo docType partyName grandTotal voidRequest')
          .sort({ 'voidRequest.requestedAt': -1 })
          .limit(5)
          .lean(),
        Vehicle.find({
          status: { $in: ['READY_FOR_SALE', 'IN_PREP', 'WAIT_RECEIVING'] },
          receivedAt: { $lte: agingCutoff },
        })
          .select('vin brand modelSnapshot color licensePlate status receivedAt')
          .sort({ receivedAt: 1 })
          .limit(6)
          .lean(),
        Vehicle.countDocuments({
          status: { $in: ['READY_FOR_SALE', 'IN_PREP', 'WAIT_RECEIVING'] },
          receivedAt: { $lte: agingCutoff },
        }),
        AccountingDoc.find({
          docType: 'AR_FINANCE',
          status: { $in: ['UNPAID', 'PARTIAL'] },
          dueDate: { $lt: todayStart },
        })
          .select('docNo partyName grandTotal paidAmount dueDate status')
          .sort({ dueDate: 1 })
          .limit(5)
          .lean(),
        AccountingDoc.countDocuments({
          docType: 'AR_FINANCE',
          status: { $in: ['UNPAID', 'PARTIAL'] },
          dueDate: { $lt: todayStart },
        }),
        Vehicle.find({
          status: 'DELIVERED',
          $or: [
            { 'docsTracking.registrationStatus': { $nin: ['REGISTERED', 'COMPLETED'] } },
            { 'docsTracking.greenBookLocation': { $in: ['NOT_RECEIVED', 'AT_DLT'] } },
          ],
        })
          .select('vin brand modelSnapshot color licensePlate docsTracking updatedAt')
          .sort({ updatedAt: 1 })
          .limit(5)
          .lean(),
        Vehicle.countDocuments({
          status: 'DELIVERED',
          $or: [
            { 'docsTracking.registrationStatus': { $nin: ['REGISTERED', 'COMPLETED'] } },
            { 'docsTracking.greenBookLocation': { $in: ['NOT_RECEIVED', 'AT_DLT'] } },
          ],
        }),
      ]);

      const approvalItems = [
        ...pendingPurchases.map((p) => ({
          id: String(p._id),
          title: `${p.docNo} — ${p.docType === 'USED_APPRAISAL' ? vehicleTitle(p.vehicleInfo) : p.supplierId?.name || 'ใบสั่งซื้อ PO'}`,
          meta: p.docType === 'USED_APPRAISAL' ? `ขอซื้อรถมือ 2 • ฿${Number(p.requestedBuyPrice || 0).toLocaleString('th-TH')}` : `ใบสั่งซื้อ PO • ฿${Number(p.totalAmount || 0).toLocaleString('th-TH')}`,
          status: 'PENDING',
          route: 'approvals',
          actionLabel: 'พิจารณา',
        })),
        ...pendingDiscounts.map((d) => ({
          id: String(d._id),
          title: `${d.docNo} — ขอส่วนลดพิเศษ ${d.customerId?.fullName || ''}`,
          meta: `${vehicleTitle(d.vehicleId)} • ส่วนลด ฿${Number(d.discountAmount || 0).toLocaleString('th-TH')}`,
          status: 'PENDING',
          route: 'approvals',
          actionLabel: 'พิจารณา',
        })),
        ...pendingAdjusts.map((s) => ({
          id: String(s._id),
          title: `${s.docNo || 'AUD'} — ปรับยอดสต็อก ${s.productId?.name || ''}`,
          meta: `${s.productId?.sku || ''} • ${s.qtyChange > 0 ? '+' : ''}${s.qtyChange} ${s.productId?.unit || 'ชิ้น'}`,
          status: 'PENDING',
          route: 'approvals',
          actionLabel: 'พิจารณา',
        })),
        ...pendingVoids.map((v) => ({
          id: String(v._id),
          title: `${v.docNo} — ขอยกเลิกเอกสาร (VOID)`,
          meta: `${v.partyName || ''} • ${v.voidRequest?.reason || ''}`,
          status: 'PENDING',
          route: 'approvals',
          actionLabel: 'พิจารณา',
        })),
      ].slice(0, 8);

      const appTotal = approvalCounts?.total || 0;
      kpis = [
        { label: 'รายการรออนุมัติ', value: appTotal, unit: 'รายการ', tone: appTotal > 0 ? 'rose' : 'emerald', icon: 'shield-check', route: 'approvals' },
        { label: `รถจอดค้าง ≥ ${agingThreshold} วัน`, value: agingTotal, unit: 'คัน', tone: agingTotal > 0 ? 'amber' : 'emerald', icon: 'clock', route: 'financial-reports', routeParams: { initialTab: 'aging' } },
        { label: 'ไฟแนนซ์ค้างรับเกินกำหนด', value: overdueArTotal, unit: 'รายการ', tone: overdueArTotal > 0 ? 'rose' : 'emerald', icon: 'banknote', route: 'accounting', routeParams: { initialTab: 'docs' } },
        { label: 'ส่งมอบแล้ว รอทะเบียน/เล่ม', value: regPendingTotal, unit: 'คัน', tone: regPendingTotal > 0 ? 'amber' : 'emerald', icon: 'file-clock', route: 'financial-reports', routeParams: { initialTab: 'overdue_docs' } },
      ];

      queues = [
        {
          id: 'mgmt-approvals',
          title: 'ศูนย์อนุมัติรายการ',
          subtitle: 'ใบที่ 1 ซื้อมือ 2, ใบสั่งซื้อ PO, ส่วนลดพิเศษ, ปรับสต็อก และคำขอ VOID',
          tone: appTotal > 0 ? 'rose' : 'emerald',
          count: appTotal,
          route: 'approvals',
          items: approvalItems,
        },
        {
          id: 'mgmt-aging',
          title: `รถจอดค้างสต็อก (≥ ${agingThreshold} วัน)`,
          subtitle: 'ควรพิจารณากระตุ้นการขายหรือปรับราคาตั้งขาย',
          tone: agingTotal > 0 ? 'amber' : 'slate',
          count: agingTotal,
          route: 'vehicles',
          items: agingVehicles.map((v) => ({
            id: String(v._id),
            vehicleId: String(v._id),
            title: vehicleTitle(v),
            meta: `${vehicleMeta(v)} • ค้าง ${daysSince(v.receivedAt)} วัน`,
            status: v.status,
            actionLabel: 'ดูข้อมูลรถ',
          })),
        },
        {
          id: 'mgmt-ar-overdue',
          title: 'ไฟแนนซ์ค้างรับเกินกำหนด',
          subtitle: 'ติดตามยอดโอนจากบริษัทไฟแนนซ์ (AR Finance)',
          tone: overdueArTotal > 0 ? 'rose' : 'slate',
          count: overdueArTotal,
          route: 'accounting',
          routeParams: { initialTab: 'docs' },
          items: overdueArDocs.map((d) => ({
            id: String(d._id),
            title: `${d.docNo} — ${d.partyName || 'ไฟแนนซ์'}`,
            meta: `คงเหลือ ฿${Number(round2((d.grandTotal || 0) - (d.paidAmount || 0))).toLocaleString('th-TH')} • เลยกำหนด ${daysSince(d.dueDate)} วัน`,
            status: d.status,
            route: 'accounting',
            routeParams: { initialTab: 'docs', search: d.docNo },
            actionLabel: 'เปิดดู',
          })),
        },
        {
          id: 'mgmt-reg',
          title: 'ทะเบียนและเล่มเขียวค้างติดตาม',
          subtitle: 'รถที่ส่งมอบแล้วแต่ยังไม่ปิดงานทะเบียน/โอนเล่ม',
          tone: regPendingTotal > 0 ? 'amber' : 'slate',
          count: regPendingTotal,
          route: 'financial-reports',
          routeParams: { initialTab: 'overdue_docs' },
          items: regPendingVehicles.map((v) => ({
            id: String(v._id),
            vehicleId: String(v._id),
            title: vehicleTitle(v),
            meta: `${vehicleMeta(v)}`,
            status: v.status,
            actionLabel: 'ดูข้อมูลรถ',
          })),
        },
      ];

      addAction('approvals', 'เปิดศูนย์อนุมัติ', 'shield-check', 'approvals', {}, 'primary');
      addAction('financial-reports', 'ดูงบกำไรขาดทุน (P&L)', 'trending-up', 'financial-reports', { initialTab: 'pnl' });
      addAction('financial-reports', 'รายงานบริหาร 5 ชุด', 'bar-chart-3', 'financial-reports', { initialTab: 'aging' });
      addAction('dashboard', 'ภาพรวมผู้บริหาร', 'layout-dashboard', 'dashboard');
    } else if (role === ROLES.PURCHASING) {
      const [draftPricing, pendingApp, poWaitReceive, lowStock, missingGreenBook] = await Promise.all([
        PurchaseAppraisal.find({ docType: 'USED_APPRAISAL', approvalStatus: 'DRAFT', inspectionCompleted: true })
          .select('docNo vehicleInfo sellerInfo estimatedReconCost updatedAt')
          .sort({ updatedAt: -1 })
          .limit(8)
          .lean(),
        PurchaseAppraisal.find({ approvalStatus: 'PENDING' })
          .select('docNo docType vehicleInfo supplierId createdAt')
          .populate('supplierId', 'name')
          .sort({ createdAt: -1 })
          .limit(8)
          .lean(),
        PurchaseAppraisal.find({
          docType: { $in: ['NEW_BIKE_PO', 'PARTS_PO'] },
          approvalStatus: 'APPROVED',
          receivedStatus: { $ne: 'RECEIVED' },
        })
          .select('docNo docType supplierId receivedStatus createdAt')
          .populate('supplierId', 'name')
          .sort({ createdAt: -1 })
          .limit(8)
          .lean(),
        Product.find({ isActive: true, $expr: { $lte: ['$sellableQty', '$reorderPoint'] } })
          .select('sku name sellableQty reorderPoint unit')
          .sort({ sellableQty: 1 })
          .limit(8)
          .lean(),
        Vehicle.find({ condition: 'USED', status: { $ne: 'CANCELLED' }, 'docsTracking.greenBookLocation': 'NOT_RECEIVED' })
          .select('vin brand modelSnapshot color licensePlate status')
          .sort({ createdAt: -1 })
          .limit(6)
          .lean(),
      ]);

      kpis = [
        { label: 'รอเสนอราคาซื้อ', value: draftPricing.length, unit: 'คัน', tone: draftPricing.length ? 'amber' : 'emerald', icon: 'tag', route: 'purchasing' },
        { label: 'รอผู้บริหารอนุมัติ', value: pendingApp.length, unit: 'ใบ', tone: 'sky', icon: 'clock', route: 'purchasing' },
        { label: 'PO รอรับเข้าคลัง', value: poWaitReceive.length, unit: 'ใบ', tone: poWaitReceive.length ? 'amber' : 'emerald', icon: 'package-check', route: 'purchasing' },
        { label: 'อะไหล่ใกล้หมดสต็อก', value: lowStock.length, unit: 'รายการ', tone: lowStock.length ? 'rose' : 'emerald', icon: 'alert-triangle', route: 'inventory' },
      ];

      queues = [
        {
          id: 'pur-pricing',
          title: 'ใบประเมินตรวจสภาพแล้ว — รอเสนอราคา',
          subtitle: 'ฝ่ายตรวจสอบประเมินสภาพเสร็จแล้ว รอจัดซื้อตั้งราคาขอซื้อส่งอนุมัติ',
          tone: 'amber',
          count: draftPricing.length,
          route: 'purchasing',
          items: draftPricing.map((p) => ({
            id: String(p._id),
            title: `${p.docNo} — ${vehicleTitle(p.vehicleInfo)}`,
            meta: `${p.sellerInfo?.name || 'ผู้ขาย'} • ${p.vehicleInfo?.licensePlate || p.vehicleInfo?.vin || ''}`,
            status: 'DRAFT',
            route: 'purchasing',
            actionLabel: 'เสนอราคา',
          })),
        },
        {
          id: 'pur-receive',
          title: 'ใบสั่งซื้อ (PO) รอรับเข้าคลัง',
          subtitle: 'อนุมัติแล้วแต่ยังรับรถหรืออะไหล่เข้าคลังไม่ครบ',
          tone: 'sky',
          count: poWaitReceive.length,
          route: 'purchasing',
          items: poWaitReceive.map((p) => ({
            id: String(p._id),
            title: `${p.docNo} — ${p.supplierId?.name || 'คู่ค้า'}`,
            meta: p.docType === 'NEW_BIKE_PO' ? 'PO รถจักรยานยนต์ใหม่' : 'PO อะไหล่/ชุดแต่ง',
            status: p.receivedStatus,
            route: 'purchasing',
            actionLabel: 'ดำเนินการ',
          })),
        },
        {
          id: 'pur-lowstock',
          title: 'อะไหล่ / ชุดแต่ง ต่ำกว่าจุดสั่งซื้อ',
          subtitle: 'ยอดพร้อมขายต่ำกว่าหรือเท่ากับจุดแจ้งเตือน',
          tone: 'rose',
          count: lowStock.length,
          route: 'inventory',
          items: lowStock.map((p) => ({
            id: String(p._id),
            title: `${p.sku} — ${p.name}`,
            meta: `คงเหลือ ${p.sellableQty} / จุดสั่งซื้อ ${p.reorderPoint} ${p.unit || 'ชิ้น'}`,
            status: 'PENDING',
            route: 'inventory',
            actionLabel: 'ดูสต็อก',
          })),
        },
        {
          id: 'pur-greenbook',
          title: 'รถมือ 2 ที่ยังไม่ได้รับเล่มเขียวเข้าตู้',
          subtitle: 'ติดตามเล่มเขียวและเอกสารโอนจากผู้ขาย',
          tone: 'amber',
          count: missingGreenBook.length,
          route: 'vehicles',
          items: missingGreenBook.map((v) => ({
            id: String(v._id),
            vehicleId: String(v._id),
            title: vehicleTitle(v),
            meta: vehicleMeta(v),
            status: v.status,
            actionLabel: 'ดูข้อมูลรถ',
          })),
        },
      ];

      addAction('purchasing', 'เปิดหน้าจัดซื้อ & ใบที่ 1', 'shopping-bag', 'purchasing', {}, 'primary');
      addAction('inventory', 'เช็กคลังอะไหล่', 'boxes', 'inventory');
      addAction('vehicles', 'คลังรถจักรยานยนต์', 'bike', 'vehicles');
    } else if (role === ROLES.INSPECTION) {
      const [waitAppraisal, waitBasePrep, waitAccPrep, waitJobQc] = await Promise.all([
        PurchaseAppraisal.find({ docType: 'USED_APPRAISAL', approvalStatus: 'DRAFT', inspectionCompleted: { $ne: true } })
          .select('docNo vehicleInfo sellerInfo createdAt')
          .sort({ createdAt: -1 })
          .limit(8)
          .lean(),
        VehiclePrep.find({ prepType: { $in: ['NEW_PDI', 'USED_RECON'] }, qcStatus: { $ne: 'QC_PASSED' } })
          .select('docNo prepType qcStatus vehicleId createdAt')
          .populate('vehicleId', 'vin brand modelSnapshot color licensePlate')
          .sort({ createdAt: -1 })
          .limit(8)
          .lean(),
        VehiclePrep.find({ prepType: 'ACCESSORY_INSTALL', qcStatus: { $ne: 'QC_PASSED' } })
          .select('docNo prepType qcStatus vehicleId createdAt')
          .populate('vehicleId', 'vin brand modelSnapshot color licensePlate')
          .sort({ createdAt: -1 })
          .limit(8)
          .lean(),
        ServiceJob.find({ status: 'IN_PROGRESS' })
          .select('jobNo jobType status vehicleInfo customerId updatedAt')
          .populate('customerId', 'fullName')
          .sort({ updatedAt: -1 })
          .limit(6)
          .lean(),
      ]);

      kpis = [
        { label: 'รอประเมินสภาพมือ 2', value: waitAppraisal.length, unit: 'คัน', tone: waitAppraisal.length ? 'amber' : 'emerald', icon: 'search-check', route: 'inspection' },
        { label: 'รอ PDI / เก็บงาน QC', value: waitBasePrep.length, unit: 'คัน', tone: waitBasePrep.length ? 'sky' : 'emerald', icon: 'clipboard-check', route: 'inspection' },
        { label: 'รอ QC ชุดแต่งส่งมอบ', value: waitAccPrep.length, unit: 'คัน', tone: waitAccPrep.length ? 'rose' : 'emerald', icon: 'sparkles', route: 'inspection' },
        { label: 'ใบงานซ่อมกำลังทำ/รอ QC', value: waitJobQc.length, unit: 'ใบ', tone: 'slate', icon: 'wrench', route: 'service-jobs' },
      ];

      queues = [
        {
          id: 'ins-appraisal',
          title: 'รถมือ 2 รอประเมินสภาพ (ใบที่ 1)',
          subtitle: 'ตรวจสภาพและถ่ายรูปเพื่อส่งให้ฝ่ายจัดซื้อตั้งราคา',
          tone: 'amber',
          count: waitAppraisal.length,
          route: 'inspection',
          items: waitAppraisal.map((p) => ({
            id: String(p._id),
            title: `${p.docNo} — ${vehicleTitle(p.vehicleInfo)}`,
            meta: `${p.vehicleInfo?.licensePlate || p.vehicleInfo?.vin || '-'} • ${p.sellerInfo?.name || ''}`,
            status: 'DRAFT',
            route: 'inspection',
            actionLabel: 'ตรวจสภาพ',
          })),
        },
        {
          id: 'ins-base',
          title: 'รถรอตรวจรับ PDI / เก็บงาน QC (ใบที่ 2)',
          subtitle: 'ผ่าน QC แล้วรถจึงจะขึ้นสถานะ "พร้อมขาย"',
          tone: 'sky',
          count: waitBasePrep.length,
          route: 'inspection',
          items: waitBasePrep.map((p) => ({
            id: String(p._id),
            vehicleId: p.vehicleId ? String(p.vehicleId._id) : null,
            title: `${p.docNo} — ${vehicleTitle(p.vehicleId)}`,
            meta: `${p.prepType === 'NEW_PDI' ? 'PDI รถใหม่' : 'เก็บงานมือ 2'} • ${vehicleMeta(p.vehicleId)}`,
            status: p.qcStatus,
            route: 'inspection',
            actionLabel: 'ตรวจ QC',
          })),
        },
        {
          id: 'ins-acc',
          title: 'รอ QC ติดตั้งชุดแต่งก่อนส่งมอบ',
          subtitle: 'ฝ่ายขายและลูกค้ารอรับรถ — ต้องผ่าน QC ชุดแต่งจึงปลดล็อกใบที่ 4',
          tone: 'rose',
          count: waitAccPrep.length,
          route: 'inspection',
          items: waitAccPrep.map((p) => ({
            id: String(p._id),
            vehicleId: p.vehicleId ? String(p.vehicleId._id) : null,
            title: `${p.docNo} — ${vehicleTitle(p.vehicleId)}`,
            meta: vehicleMeta(p.vehicleId),
            status: p.qcStatus,
            route: 'inspection',
            actionLabel: 'ตรวจ QC',
          })),
        },
      ];

      addAction('inspection', 'เปิดคิวตรวจสภาพ & QC', 'clipboard-check', 'inspection', {}, 'primary');
      addAction('service-jobs', 'ดูใบงานซ่อม', 'wrench', 'service-jobs');
    } else if (role === ROLES.INVENTORY) {
      const [pendingReqs, waitReceivePos, lowStock, waitDocsVehicles] = await Promise.all([
        PartRequisition.find({ status: 'PENDING' })
          .select('reqNo refType refDocNo vehicleLabel requestedBy items createdAt')
          .populate('requestedBy', 'fullName')
          .sort({ createdAt: -1 })
          .limit(8)
          .lean(),
        PurchaseAppraisal.find({
          docType: { $in: ['NEW_BIKE_PO', 'PARTS_PO', 'USED_APPRAISAL'] },
          approvalStatus: 'APPROVED',
          receivedStatus: { $ne: 'RECEIVED' },
        })
          .select('docNo docType receivedStatus vehicleInfo supplierId createdAt')
          .populate('supplierId', 'name')
          .sort({ createdAt: -1 })
          .limit(8)
          .lean(),
        Product.find({ isActive: true, $expr: { $lte: ['$sellableQty', '$reorderPoint'] } })
          .select('sku name sellableQty reorderPoint unit')
          .sort({ sellableQty: 1 })
          .limit(8)
          .lean(),
        Vehicle.find({
          status: { $nin: ['CANCELLED'] },
          $or: [
            { 'docsTracking.greenBookLocation': { $in: ['NOT_RECEIVED', 'AT_DLT'] } },
            { 'docsTracking.registrationStatus': { $in: ['PENDING_DOC', 'AT_DLT', 'TRANSFER_IN_PROGRESS'] } },
          ],
        })
          .select('vin brand modelSnapshot color licensePlate status docsTracking')
          .sort({ updatedAt: -1 })
          .limit(6)
          .lean(),
      ]);

      kpis = [
        { label: 'ใบเบิกอะไหล่รอจ่าย', value: pendingReqCount, unit: 'ใบ', tone: pendingReqCount ? 'rose' : 'emerald', icon: 'clipboard-list', route: 'part-requisitions' },
        { label: 'รอรับรถ/อะไหล่เข้าคลัง', value: waitReceivePos.length, unit: 'รายการ', tone: waitReceivePos.length ? 'amber' : 'emerald', icon: 'package-plus', route: 'purchasing' },
        { label: 'สินค้าใกล้หมดคลัง', value: lowStock.length, unit: 'รายการ', tone: lowStock.length ? 'amber' : 'emerald', icon: 'alert-triangle', route: 'inventory' },
        { label: 'รอติดตามเล่ม/ป้าย', value: waitDocsVehicles.length, unit: 'คัน', tone: 'sky', icon: 'file-text', route: 'vehicles' },
      ];

      queues = [
        {
          id: 'inv-reqs',
          title: 'ใบเบิกอะไหล่รอจ่ายของ (REQ)',
          subtitle: 'ช่างขอเบิก — ตรวจสอบและกดจ่ายเพื่อตัดสต็อก',
          tone: 'rose',
          count: pendingReqCount,
          route: 'part-requisitions',
          items: pendingReqs.map((r) => ({
            id: String(r._id),
            title: `${r.reqNo} — ${r.refDocNo || r.vehicleLabel || 'เบิกใช้งาน'}`,
            meta: `ผู้เบิก: ${r.requestedBy?.fullName || '-'} • ${(r.items || []).length} รายการ`,
            status: 'PENDING',
            route: 'part-requisitions',
            actionLabel: 'จ่ายของ',
          })),
        },
        {
          id: 'inv-receive',
          title: 'รายการรอรับเข้าคลัง',
          subtitle: 'PO หรือใบประเมินที่อนุมัติแล้ว รอตรวจรับเข้าสต็อก',
          tone: 'amber',
          count: waitReceivePos.length,
          route: 'purchasing',
          items: waitReceivePos.map((p) => ({
            id: String(p._id),
            title: `${p.docNo} — ${p.docType === 'USED_APPRAISAL' ? vehicleTitle(p.vehicleInfo) : p.supplierId?.name || 'คู่ค้า'}`,
            meta: p.docType === 'PARTS_PO' ? 'PO อะไหล่/ชุดแต่ง' : p.docType === 'NEW_BIKE_PO' ? 'PO รถใหม่' : 'รับซื้อรถมือ 2',
            status: p.receivedStatus,
            route: 'purchasing',
            actionLabel: 'รับเข้าคลัง',
          })),
        },
        {
          id: 'inv-low',
          title: 'สินค้าใกล้หมดคลัง (ต่ำกว่าจุดสั่งซื้อ)',
          subtitle: 'แจ้งฝ่ายจัดซื้อเพื่อเปิดใบสั่งซื้อเติมสต็อก',
          tone: 'amber',
          count: lowStock.length,
          route: 'inventory',
          items: lowStock.map((p) => ({
            id: String(p._id),
            title: `${p.sku} — ${p.name}`,
            meta: `คงเหลือ ${p.sellableQty} / จุดสั่งซื้อ ${p.reorderPoint} ${p.unit || 'ชิ้น'}`,
            status: 'PENDING',
            route: 'inventory',
            actionLabel: 'ดูสินค้า',
          })),
        },
      ];

      addAction('part-requisitions', 'จ่ายใบเบิกอะไหล่', 'clipboard-list', 'part-requisitions', {}, 'primary');
      addAction('inventory', 'จัดการคลังอะไหล่', 'boxes', 'inventory');
      addAction('vehicles', 'คลังรถจักรยานยนต์', 'bike', 'vehicles');
    } else if (role === ROLES.SALES) {
      const [readyToDeliverDeals, financePendingDeals, expiringDeals, readyVehiclesCount] = await Promise.all([
        SalesDeal.find({
          status: 'ACTIVE',
          settlementStatus: 'PAYMENT_VERIFIED',
          $or: [{ saleType: 'CASH' }, { 'financeInfo.financeStatus': 'APPROVED' }],
        })
          .select('docNo saleType vehicleId customerId vehiclePrice createdAt')
          .populate('vehicleId', 'vin brand modelSnapshot color licensePlate')
          .populate('customerId', 'fullName phone')
          .sort({ updatedAt: -1 })
          .limit(8)
          .lean(),
        SalesDeal.find({
          status: 'ACTIVE',
          saleType: 'FINANCE',
          'financeInfo.financeStatus': 'SUBMITTED',
        })
          .select('docNo vehicleId customerId financeInfo.financeCompanyId financeInfo.submittedAt')
          .populate('vehicleId', 'vin brand modelSnapshot color licensePlate')
          .populate('customerId', 'fullName phone')
          .populate('financeInfo.financeCompanyId', 'name')
          .sort({ 'financeInfo.submittedAt': 1 })
          .limit(8)
          .lean(),
        SalesDeal.find({
          status: 'ACTIVE',
          reservationExpiresAt: { $ne: null, $lte: in3Days },
        })
          .select('docNo vehicleId customerId reservationExpiresAt')
          .populate('vehicleId', 'vin brand modelSnapshot color licensePlate')
          .populate('customerId', 'fullName phone')
          .sort({ reservationExpiresAt: 1 })
          .limit(6)
          .lean(),
        Vehicle.countDocuments({ status: 'READY_FOR_SALE' }),
      ]);

      badges.deliveries = readyToDeliverDeals.length;
      kpis = [
        { label: 'พร้อมออกใบส่งมอบ', value: readyToDeliverDeals.length, unit: 'คัน', tone: readyToDeliverDeals.length ? 'emerald' : 'slate', icon: 'key', route: 'deliveries' },
        { label: 'รอติดตามผลไฟแนนซ์', value: financePendingDeals.length, unit: 'เคส', tone: financePendingDeals.length ? 'amber' : 'emerald', icon: 'clock', route: 'sales' },
        { label: 'ใบจองใกล้หมดอายุ', value: expiringDeals.length, unit: 'ใบ', tone: expiringDeals.length ? 'rose' : 'emerald', icon: 'calendar-clock', route: 'sales' },
        { label: 'รถพร้อมขายในสต็อก', value: readyVehiclesCount, unit: 'คัน', tone: 'sky', icon: 'bike', route: 'vehicles' },
      ];

      queues = [
        {
          id: 'sales-deliver',
          title: 'พร้อมออกใบส่งมอบ (ใบที่ 4)',
          subtitle: 'ไฟแนนซ์ผ่านและบัญชียืนยันรับเงินครบแล้ว — ตรวจสอบ QC แล้วนัดส่งมอบได้เลย',
          tone: 'emerald',
          count: readyToDeliverDeals.length,
          route: 'deliveries',
          items: readyToDeliverDeals.map((d) => ({
            id: String(d._id),
            vehicleId: d.vehicleId ? String(d.vehicleId._id) : null,
            title: `${d.docNo} — ${d.customerId?.fullName || 'ลูกค้า'}`,
            meta: `${vehicleTitle(d.vehicleId)} • ${d.customerId?.phone || ''}`,
            status: 'READY_FOR_DELIVERY',
            route: 'deliveries',
            actionLabel: 'ส่งมอบรถ',
          })),
        },
        {
          id: 'sales-fin',
          title: 'เคสไฟแนนซ์รอติดตามผล',
          subtitle: 'ยื่นเรื่องแล้ว รอผลอนุมัติจากบริษัทไฟแนนซ์',
          tone: 'amber',
          count: financePendingDeals.length,
          route: 'sales',
          items: financePendingDeals.map((d) => ({
            id: String(d._id),
            title: `${d.docNo} — ${d.customerId?.fullName || 'ลูกค้า'}`,
            meta: `${d.financeInfo?.financeCompanyId?.name || 'ไฟแนนซ์'} • ยื่นมาแล้ว ${daysSince(d.financeInfo?.submittedAt)} วัน`,
            status: 'SUBMITTED',
            route: 'sales',
            actionLabel: 'อัปเดตผล',
          })),
        },
        {
          id: 'sales-expiring',
          title: 'ใบจองใกล้หมดอายุ (ภายใน 3 วัน)',
          subtitle: 'รีบติดต่อลูกค้ายืนยันการรับรถหรือต่ออายุใบจอง',
          tone: 'rose',
          count: expiringDeals.length,
          route: 'sales',
          items: expiringDeals.map((d) => {
            const left = daysUntil(d.reservationExpiresAt);
            return {
              id: String(d._id),
              title: `${d.docNo} — ${d.customerId?.fullName || 'ลูกค้า'}`,
              meta: `${vehicleTitle(d.vehicleId)} • ${left <= 0 ? 'เกินกำหนดแล้ว' : `เหลือ ${left} วัน`}`,
              status: 'PENDING',
              route: 'sales',
              actionLabel: 'ดูใบจอง',
            };
          }),
        },
      ];

      addAction('vehicles', 'เช็กรถพร้อมขาย', 'bike', 'vehicles', { status: 'READY_FOR_SALE' }, 'primary');
      addAction('pos', 'เปิดขายหน้าร้าน (POS)', 'shopping-cart', 'pos');
      addAction('service-jobs', 'เปิดใบงานซ่อม/แต่ง', 'wrench', 'service-jobs');
      addAction('sales', 'เปิดใบจอง / คำนวณผ่อน', 'badge-dollar-sign', 'sales');
    } else if (role === ROLES.ACCOUNTING) {
      const [verifyDeals, arFinanceDocs, apDocs, jobsReadyBill] = await Promise.all([
        SalesDeal.find({
          status: 'ACTIVE',
          settlementStatus: 'PENDING',
          $or: [{ saleType: 'CASH' }, { 'financeInfo.financeStatus': 'APPROVED' }],
        })
          .select('docNo saleType vehicleId customerId vehiclePrice payments updatedAt')
          .populate('vehicleId', 'vin brand modelSnapshot color licensePlate')
          .populate('customerId', 'fullName phone')
          .sort({ updatedAt: -1 })
          .limit(10)
          .lean(),
        AccountingDoc.find({ docType: 'AR_FINANCE', status: { $in: ['UNPAID', 'PARTIAL'] } })
          .select('docNo partyName grandTotal paidAmount dueDate status')
          .sort({ dueDate: 1 })
          .limit(8)
          .lean(),
        AccountingDoc.find({ docType: 'AP_SUPPLIER', status: { $in: ['UNPAID', 'PARTIAL'] } })
          .select('docNo partyName grandTotal paidAmount dueDate status')
          .sort({ dueDate: 1 })
          .limit(8)
          .lean(),
        ServiceJob.find({ status: 'QC_PASSED', billedDocId: null })
          .select('jobNo jobType customerId totalAmount updatedAt')
          .populate('customerId', 'fullName')
          .sort({ updatedAt: -1 })
          .limit(6)
          .lean(),
      ]);

      badges.accounting = verifyDeals.length;
      kpis = [
        { label: 'ใบที่ 3 รอยืนยันรับเงิน', value: verifyDeals.length, unit: 'คัน', tone: verifyDeals.length ? 'rose' : 'emerald', icon: 'check-circle-2', route: 'accounting', routeParams: { initialTab: 'deals_verify' } },
        { label: 'ไฟแนนซ์ค้างโอน (AR)', value: arFinanceDocs.length, unit: 'ใบ', tone: arFinanceDocs.length ? 'amber' : 'emerald', icon: 'banknote', route: 'accounting', routeParams: { initialTab: 'docs' } },
        { label: 'เจ้าหนี้ค้างจ่าย (AP)', value: apDocs.length, unit: 'ใบ', tone: apDocs.length ? 'sky' : 'emerald', icon: 'wallet', route: 'accounting', routeParams: { initialTab: 'docs' } },
        { label: 'ใบงานช่างรอออกบิล', value: jobsReadyBill.length, unit: 'ใบ', tone: jobsReadyBill.length ? 'amber' : 'emerald', icon: 'receipt', route: 'service-jobs' },
      ];

      queues = [
        {
          id: 'acc-verify',
          title: 'ใบที่ 3 รอยืนยันรับเงิน (ปลดล็อกส่งมอบรถ)',
          subtitle: 'งานเร่งด่วน — ฝ่ายขายรอกดยืนยันเพื่อออกใบส่งมอบ (ใบที่ 4)',
          tone: 'rose',
          count: verifyDeals.length,
          route: 'accounting',
          routeParams: { initialTab: 'deals_verify' },
          items: verifyDeals.map((d) => ({
            id: String(d._id),
            title: `${d.docNo} — ${d.customerId?.fullName || 'ลูกค้า'}`,
            meta: `${vehicleTitle(d.vehicleId)} • ${d.saleType === 'CASH' ? 'เงินสด' : 'ผ่อนไฟแนนซ์'} • ชำระแล้ว ${(d.payments || []).length} งวด`,
            status: 'PENDING',
            route: 'accounting',
            routeParams: { initialTab: 'deals_verify', search: d.docNo },
            actionLabel: 'ตรวจสอบรับเงิน',
          })),
        },
        {
          id: 'acc-ar',
          title: 'ลูกหนี้ไฟแนนซ์ค้างโอน (AR Finance)',
          subtitle: 'รอรับยอดโอนจากบริษัทไฟแนนซ์',
          tone: 'amber',
          count: arFinanceDocs.length,
          route: 'accounting',
          routeParams: { initialTab: 'docs' },
          items: arFinanceDocs.map((d) => ({
            id: String(d._id),
            title: `${d.docNo} — ${d.partyName || 'ไฟแนนซ์'}`,
            meta: `คงเหลือ ฿${Number(round2((d.grandTotal || 0) - (d.paidAmount || 0))).toLocaleString('th-TH')}${d.dueDate && new Date(d.dueDate) < todayStart ? ' • เกินกำหนด' : ''}`,
            status: d.status,
            route: 'accounting',
            routeParams: { initialTab: 'docs', search: d.docNo },
            actionLabel: 'รับชำระ',
          })),
        },
        {
          id: 'acc-ap',
          title: 'เจ้าหนี้ถึงกำหนดจ่าย (AP)',
          subtitle: 'ค่ารถ / ค่าอะไหล่ค้างจ่ายคู่ค้า',
          tone: 'sky',
          count: apDocs.length,
          route: 'accounting',
          routeParams: { initialTab: 'docs' },
          items: apDocs.map((d) => ({
            id: String(d._id),
            title: `${d.docNo} — ${d.partyName || 'คู่ค้า'}`,
            meta: `คงเหลือ ฿${Number(round2((d.grandTotal || 0) - (d.paidAmount || 0))).toLocaleString('th-TH')}`,
            status: d.status,
            route: 'accounting',
            routeParams: { initialTab: 'docs', search: d.docNo },
            actionLabel: 'จ่ายชำระ',
          })),
        },
        {
          id: 'acc-jobs',
          title: 'ใบงานช่างผ่าน QC รอออกบิล',
          subtitle: 'ส่งยอดออกใบเสร็จ/ใบกำกับภาษี',
          tone: 'amber',
          count: jobsReadyBill.length,
          route: 'service-jobs',
          items: jobsReadyBill.map((j) => ({
            id: String(j._id),
            title: `${j.jobNo} — ${j.customerId?.fullName || 'ลูกค้า'}`,
            meta: `ยอดรวม ฿${Number(j.totalAmount || 0).toLocaleString('th-TH')}`,
            status: 'QC_PASSED',
            route: 'service-jobs',
            actionLabel: 'ออกบิล',
          })),
        },
      ];

      addAction('accounting', 'บันทึกค่าใช้จ่ายรายวัน', 'receipt', 'accounting', { initialTab: 'coa' }, 'primary');
      addAction('accounting', 'บันทึกค่าคอมไฟแนนซ์', 'percent', 'accounting', { initialTab: 'coa' });
      addAction('financial-reports', 'ดูงบกำไรขาดทุน (P&L)', 'trending-up', 'financial-reports', { initialTab: 'pnl' });
      addAction('accounting', 'ยืนยันรับเงินใบที่ 3', 'check-circle-2', 'accounting', { initialTab: 'deals_verify' });
    } else {
      // MECHANIC (and any fallback role)
      const [openJobs, waitPartsJobs, myReqs, activePreps] = await Promise.all([
        ServiceJob.find({ status: { $in: ['OPEN', 'IN_PROGRESS', 'WAIT_PARTS'] } })
          .select('jobNo jobType status vehicleInfo customerId assignedMechanicId symptomOrRequest updatedAt')
          .populate('customerId', 'fullName')
          .sort({ updatedAt: -1 })
          .limit(10)
          .lean(),
        ServiceJob.countDocuments({ status: 'WAIT_PARTS' }),
        PartRequisition.find({ status: 'PENDING' })
          .select('reqNo refDocNo vehicleLabel items createdAt')
          .sort({ createdAt: -1 })
          .limit(6)
          .lean(),
        VehiclePrep.find({ qcStatus: { $in: ['IN_PROGRESS', 'QC_FAILED'] } })
          .select('docNo prepType qcStatus vehicleId updatedAt')
          .populate('vehicleId', 'vin brand modelSnapshot color licensePlate')
          .sort({ updatedAt: -1 })
          .limit(6)
          .lean(),
      ]);

      const myId = String(req.user._id);
      const sortedJobs = openJobs.sort((a, b) => {
        const am = String(a.assignedMechanicId || '') === myId ? 0 : 1;
        const bm = String(b.assignedMechanicId || '') === myId ? 0 : 1;
        return am - bm;
      });

      kpis = [
        { label: 'ใบงานช่างค้างทำ', value: sortedJobs.length, unit: 'ใบ', tone: sortedJobs.length ? 'sky' : 'emerald', icon: 'wrench', route: 'service-jobs' },
        { label: 'รออะไหล่จากสต็อก', value: waitPartsJobs, unit: 'ใบ', tone: waitPartsJobs ? 'amber' : 'emerald', icon: 'hourglass', route: 'service-jobs' },
        { label: 'ใบเบิกอะไหล่รอจ่าย', value: myReqs.length, unit: 'ใบ', tone: myReqs.length ? 'amber' : 'emerald', icon: 'clipboard-list', route: 'part-requisitions' },
        { label: 'ใบเตรียมรถกำลังทำ', value: activePreps.length, unit: 'คัน', tone: 'slate', icon: 'clipboard-check', route: 'inspection' },
      ];

      queues = [
        {
          id: 'mech-jobs',
          title: 'ใบงานช่างที่รอซ่อม / แต่ง / เคลม',
          subtitle: 'แสดงงานที่มอบหมายให้ท่านก่อน',
          tone: 'sky',
          count: sortedJobs.length,
          route: 'service-jobs',
          items: sortedJobs.map((j) => ({
            id: String(j._id),
            title: `${j.jobNo} — ${j.customerId?.fullName || 'ลูกค้า'}`,
            meta: `${j.vehicleInfo?.brand || ''} ${j.vehicleInfo?.model || ''} ${j.vehicleInfo?.licensePlate || ''}`.trim() || j.symptomOrRequest || '-',
            status: j.status,
            route: 'service-jobs',
            actionLabel: 'เปิดใบงาน',
          })),
        },
        {
          id: 'mech-reqs',
          title: 'ใบเบิกอะไหล่ที่รอฝ่ายสต็อกจ่าย',
          subtitle: 'ติดตามสถานะการจ่ายอะไหล่',
          tone: 'amber',
          count: myReqs.length,
          route: 'part-requisitions',
          items: myReqs.map((r) => ({
            id: String(r._id),
            title: `${r.reqNo} — ${r.refDocNo || r.vehicleLabel || 'เบิกอะไหล่'}`,
            meta: `${(r.items || []).length} รายการ`,
            status: 'PENDING',
            route: 'part-requisitions',
            actionLabel: 'ดูใบเบิก',
          })),
        },
        {
          id: 'mech-preps',
          title: 'รถเตรียมขาย (ใบที่ 2) กำลังเก็บงาน',
          subtitle: 'รถที่อยู่ระหว่างเก็บงานหรือต้องแก้ไขจาก QC',
          tone: 'slate',
          count: activePreps.length,
          route: 'inspection',
          items: activePreps.map((p) => ({
            id: String(p._id),
            title: `${p.docNo} — ${vehicleTitle(p.vehicleId)}`,
            meta: vehicleMeta(p.vehicleId),
            status: p.qcStatus,
            route: 'inspection',
            actionLabel: 'เปิดใบเตรียมรถ',
          })),
        },
      ];

      addAction('service-jobs', 'เปิดใบงานช่างใหม่', 'wrench', 'service-jobs', {}, 'primary');
      addAction('part-requisitions', 'สร้างใบเบิกอะไหล่ (REQ)', 'clipboard-list', 'part-requisitions');
      addAction('inspection', 'ดูใบเตรียมรถ (ใบที่ 2)', 'clipboard-check', 'inspection');
    }

    // Filter queues to ones user can actually view (always keep vehicle queues if user has vehicles)
    badges.workspace = queues.reduce((sum, q) => sum + Number(q.count || 0), 0);

    const payload = {
      role,
      generatedAt: new Date().toISOString(),
      badges,
      kpis: kpis.slice(0, 4),
      queues,
      quickActions,
      costRestricted: restricted,
    };

    res.json({ success: true, data: sanitizeForRole(payload, role) });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/workspace/global-search?q=...
 * Read-only cross-collection search (max 5 per category), strictly RBAC-scoped & cost-stripped.
 */
async function globalSearch(req, res, next) {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) {
      return res.json({ success: true, data: { query: '', groups: [], total: 0 } });
    }

    const role = req.user.role;
    const restricted = isCostRestricted(role);
    const allowedMenus = await getAllowedMenusForRole(role);
    const has = (m) => allowedMenus.includes(m);
    const rx = new RegExp(escapeRegex(q), 'i');

    const canSearchVehicles =
      has('vehicles') || has('sales') || has('inspection') || has('deliveries') || has('purchasing') || has('accounting');
    const canSearchDeals = has('sales') || has('deliveries') || has('accounting') || has('approvals');
    const canSearchCustomers =
      has('members') || has('sales') || has('pos') || has('service-jobs') || has('accounting') || has('purchasing');
    const canSearchJobs = has('service-jobs') || has('part-requisitions') || has('accounting') || has('inventory');
    const canSearchProducts =
      has('inventory') || has('pos') || has('sales') || has('purchasing') || has('inspection') || has('service-jobs') || has('part-requisitions');
    const canSearchPurchases =
      has('purchasing') || has('inspection') || has('sales') || has('accounting') || has('approvals');
    const canSearchAccDocs = !restricted ? has('accounting') : has('sales') || has('pos') || role === ROLES.MECHANIC;

    // First find matching customer/vehicle IDs to support searching deals/jobs by customer name or plate
    const [matchedCustomers, matchedVehicles] = await Promise.all([
      canSearchCustomers || canSearchDeals || canSearchJobs
        ? Customer.find({ $or: [{ fullName: rx }, { phone: rx }, { idCardOrTaxId: rx }] })
            .select('fullName phone idCardOrTaxId customerType')
            .limit(canSearchCustomers ? 5 : 10)
            .lean()
        : Promise.resolve([]),
      canSearchVehicles || canSearchDeals
        ? Vehicle.find({
            $or: [
              { vin: rx },
              { engineNo: rx },
              { licensePlate: rx },
              { color: rx },
              { 'modelSnapshot.modelName': rx },
              { 'modelSnapshot.subModel': rx },
            ],
          })
            .select('vin brand modelSnapshot color year condition status licensePlate licenseProvince sellingPrice')
            .limit(5)
            .lean()
        : Promise.resolve([]),
    ]);

    const custIds = matchedCustomers.map((c) => c._id);
    const vehIds = matchedVehicles.map((v) => v._id);

    const purchaseFilter = {
      $or: [
        { docNo: rx },
        { 'vehicleInfo.vin': rx },
        { 'vehicleInfo.licensePlate': rx },
        { 'vehicleInfo.modelName': rx },
        { 'sellerInfo.name': rx },
      ],
    };
    if (role === ROLES.SALES) {
      purchaseFilter.docType = 'USED_APPRAISAL';
    }

    const accFilter = { $or: [{ docNo: rx }, { refDocNo: rx }, { partyName: rx }] };
    if (restricted) {
      accFilter.docType = 'TAX_INV_RECEIPT';
      if (role === ROLES.MECHANIC) {
        accFilter.refType = 'ServiceJob';
      }
    }

    const [deals, jobs, products, purchases, accDocs] = await Promise.all([
      canSearchDeals
        ? SalesDeal.find({
            $or: [
              { docNo: rx },
              ...(custIds.length ? [{ customerId: { $in: custIds } }] : []),
              ...(vehIds.length ? [{ vehicleId: { $in: vehIds } }] : []),
            ],
          })
            .select('docNo saleType status settlementStatus vehiclePrice financeInfo.financeStatus customerId vehicleId')
            .populate('customerId', 'fullName phone')
            .populate('vehicleId', 'vin brand modelSnapshot licensePlate')
            .sort({ createdAt: -1 })
            .limit(5)
            .lean()
        : Promise.resolve([]),
      canSearchJobs
        ? ServiceJob.find({
            $or: [
              { jobNo: rx },
              { 'vehicleInfo.licensePlate': rx },
              { 'vehicleInfo.vin': rx },
              { 'vehicleInfo.model': rx },
              { symptomOrRequest: rx },
              ...(custIds.length ? [{ customerId: { $in: custIds } }] : []),
            ],
          })
            .select('jobNo jobType status vehicleInfo customerId')
            .populate('customerId', 'fullName')
            .sort({ createdAt: -1 })
            .limit(5)
            .lean()
        : Promise.resolve([]),
      canSearchProducts
        ? Product.find({ isActive: true, $or: [{ sku: rx }, { partNumber: rx }, { name: rx }] })
            .select('sku partNumber name category sellableQty unit sellingPrice')
            .sort({ name: 1 })
            .limit(5)
            .lean()
        : Promise.resolve([]),
      canSearchPurchases
        ? PurchaseAppraisal.find(purchaseFilter)
            .select('docNo docType approvalStatus receivedStatus vehicleInfo sellerInfo linkedVehicleId')
            .sort({ createdAt: -1 })
            .limit(5)
            .lean()
        : Promise.resolve([]),
      canSearchAccDocs
        ? AccountingDoc.find(accFilter)
            .select('docNo docType status partyName refDocNo grandTotal')
            .sort({ issueDate: -1 })
            .limit(5)
            .lean()
        : Promise.resolve([]),
    ]);

    const groups = [];
    if (canSearchVehicles && matchedVehicles.length) {
      groups.push({
        key: 'vehicles',
        label: 'รถจักรยานยนต์',
        icon: 'bike',
        items: matchedVehicles.slice(0, 5).map((v) => ({
          id: String(v._id),
          vehicleId: String(v._id),
          title: `${vehicleTitle(v)} (${v.condition === 'NEW' ? 'มือ 1' : 'มือ 2'})`,
          subtitle: vehicleMeta(v),
          status: v.status,
          type: 'vehicle',
        })),
      });
    }
    if (deals.length) {
      groups.push({
        key: 'deals',
        label: 'ดีลขาย & ไฟแนนซ์',
        icon: 'badge-dollar-sign',
        items: deals.map((d) => ({
          id: String(d._id),
          title: `${d.docNo} — ${d.customerId?.fullName || 'ลูกค้า'}`,
          subtitle: `${vehicleTitle(d.vehicleId)} • ${d.saleType === 'CASH' ? 'เงินสด' : 'ผ่อนไฟแนนซ์'}`,
          status: d.settlementStatus === 'PAYMENT_VERIFIED' ? 'PAYMENT_VERIFIED' : d.status,
          route: 'sales',
          routeParams: { search: d.docNo },
          type: 'deal',
        })),
      });
    }
    if (canSearchCustomers && matchedCustomers.length) {
      groups.push({
        key: 'customers',
        label: 'ลูกค้า & สมาชิก',
        icon: 'contact',
        items: matchedCustomers.slice(0, 5).map((c) => ({
          id: String(c._id),
          title: c.fullName,
          subtitle: [c.phone, c.idCardOrTaxId].filter(Boolean).join(' • '),
          route: 'members',
          routeParams: { search: c.fullName },
          type: 'customer',
        })),
      });
    }
    if (jobs.length) {
      groups.push({
        key: 'jobs',
        label: 'ใบงานซ่อม / แต่ง / เคลม',
        icon: 'wrench',
        items: jobs.map((j) => ({
          id: String(j._id),
          title: `${j.jobNo} — ${j.customerId?.fullName || 'ลูกค้า'}`,
          subtitle: [j.vehicleInfo?.brand, j.vehicleInfo?.model, j.vehicleInfo?.licensePlate].filter(Boolean).join(' '),
          status: j.status,
          route: 'service-jobs',
          routeParams: { search: j.jobNo },
          type: 'job',
        })),
      });
    }
    if (products.length) {
      groups.push({
        key: 'products',
        label: 'อะไหล่ / ชุดแต่ง / ดูแลรถ',
        icon: 'boxes',
        items: products.map((p) => ({
          id: String(p._id),
          title: `${p.sku} — ${p.name}`,
          subtitle: `พร้อมขาย ${p.sellableQty} ${p.unit || 'ชิ้น'} • ราคาขาย ฿${Number(p.sellingPrice || 0).toLocaleString('th-TH')}`,
          route: has('inventory') ? 'inventory' : 'pos',
          routeParams: { search: p.sku },
          type: 'product',
        })),
      });
    }
    const docItems = [
      ...purchases.map((p) => ({
        id: String(p._id),
        title: `${p.docNo} — ${p.docType === 'USED_APPRAISAL' ? vehicleTitle(p.vehicleInfo) : p.docType === 'NEW_BIKE_PO' ? 'PO รถใหม่' : 'PO อะไหล่'}`,
        subtitle: p.sellerInfo?.name || p.vehicleInfo?.licensePlate || 'เอกสารจัดซื้อ',
        status: p.approvalStatus,
        route: 'purchasing',
        routeParams: { search: p.docNo },
        type: 'purchase',
      })),
      ...accDocs.map((a) => ({
        id: String(a._id),
        title: `${a.docNo} — ${a.partyName || 'เอกสารบัญชี'}`,
        subtitle: `${a.refDocNo ? `อ้างอิง ${a.refDocNo}` : a.docType}${!restricted && a.grandTotal !== undefined ? ` • ฿${Number(a.grandTotal).toLocaleString('th-TH')}` : ''}`,
        status: a.status,
        route: !restricted ? 'accounting' : has('pos') ? 'pos' : 'sales',
        routeParams: { search: a.docNo },
        printType: a.docType === 'TAX_INV_RECEIPT' ? 'TAX_INVOICE' : null,
        type: 'accounting',
      })),
    ].slice(0, 5);
    if (docItems.length) {
      groups.push({
        key: 'docs',
        label: 'เอกสาร (PO / ใบที่ 1 / ใบเสร็จ)',
        icon: 'file-text',
        items: docItems,
      });
    }

    const total = groups.reduce((s, g) => s + g.items.length, 0);
    res.json({ success: true, data: sanitizeForRole({ query: q, groups, total }, role) });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/vehicles/:id/overview
 * Read-only Vehicle 360° Drawer payload: vehicle, 5-step stepper, delivery lock checks,
 * linked documents, merged photos, and cost/profit breakdown (MANAGEMENT & ACCOUNTING ONLY).
 */
async function getVehicleOverview(req, res, next) {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      throw createError(400, 'รหัสรถจักรยานยนต์ไม่ถูกต้อง');
    }

    const role = req.user.role;
    const restricted = isCostRestricted(role);
    const canSeeProfit = [ROLES.MANAGEMENT, ROLES.ACCOUNTING].includes(role);

    const vehicle = await Vehicle.findById(id).populate('modelId').lean();
    if (!vehicle) {
      throw createError(404, 'ไม่พบข้อมูลรถในระบบ');
    }

    const [appraisal, preps, deals, delivery, setting] = await Promise.all([
      vehicle.sourceAppraisalId
        ? PurchaseAppraisal.findById(vehicle.sourceAppraisalId)
            .populate('supplierId', 'name')
            .populate('approvedBy', 'fullName')
            .populate('inspectedBy', 'fullName')
            .lean()
        : PurchaseAppraisal.findOne({ linkedVehicleId: vehicle._id })
            .populate('supplierId', 'name')
            .populate('approvedBy', 'fullName')
            .populate('inspectedBy', 'fullName')
            .lean(),
      VehiclePrep.find({ vehicleId: vehicle._id })
        .populate('inspectedBy', 'fullName')
        .sort({ createdAt: 1 })
        .lean(),
      SalesDeal.find({ vehicleId: vehicle._id })
        .populate('customerId', 'fullName phone idCardOrTaxId')
        .populate('salesPersonId', 'fullName')
        .populate('verifiedBy', 'fullName')
        .populate('financeInfo.financeCompanyId', 'name')
        .sort({ createdAt: -1 })
        .lean(),
      Delivery.findOne({ vehicleId: vehicle._id })
        .populate('deliveredBy', 'fullName')
        .populate('qcReleasedBy', 'fullName')
        .lean(),
      Setting.findOne({ key: 'SHOP_PROFILE' }).lean(),
    ]);

    const activeDeal =
      deals.find((d) => d.status === 'ACTIVE') ||
      deals.find((d) => d.status === 'COMPLETED') ||
      deals[0] ||
      null;

    let deliveryLocks = null;
    if (activeDeal && activeDeal.status === 'ACTIVE') {
      try {
        const evalRes = await evaluateDeliveryLocks(activeDeal._id);
        deliveryLocks = {
          dealId: String(activeDeal._id),
          dealDocNo: activeDeal.docNo,
          eligible: evalRes.eligible,
          checks: evalRes.checks,
          reasons: evalRes.reasons,
        };
      } catch {
        deliveryLocks = null;
      }
    }

    // Linked accounting documents (strictly filtered for cost-restricted roles)
    const refIds = [
      ...deals.map((d) => d._id),
      ...(delivery ? [delivery._id] : []),
      ...(appraisal ? [appraisal._id] : []),
      vehicle._id,
    ];
    let accountingDocs = [];
    if (refIds.length && role !== ROLES.MECHANIC) {
      const accFilter = { refId: { $in: refIds } };
      if (restricted) {
        accFilter.docType = 'TAX_INV_RECEIPT';
      }
      const rawAcc = await AccountingDoc.find(accFilter)
        .select('docNo docType status partyName grandTotal paidAmount issueDate dueDate')
        .sort({ issueDate: -1 })
        .lean();
      accountingDocs = rawAcc.map((a) => ({
        _id: String(a._id),
        docNo: a.docNo,
        docType: a.docType,
        status: a.status,
        partyName: a.partyName,
        issueDate: a.issueDate,
        dueDate: a.dueDate,
        ...(restricted ? {} : { grandTotal: a.grandTotal, paidAmount: a.paidAmount }),
      }));
    }

    // Build 5-step workflow stepper
    const basePrep = [...preps].reverse().find((p) => ['NEW_PDI', 'USED_RECON'].includes(p.prepType));
    const accPreps = preps.filter((p) => p.prepType === 'ACCESSORY_INSTALL');
    const anyPrepFailed = preps.some((p) => p.qcStatus === 'QC_FAILED');
    const basePrepPassed = preps.some((p) => ['NEW_PDI', 'USED_RECON'].includes(p.prepType) && p.qcStatus === 'QC_PASSED');
    const needAccPrep = Boolean(activeDeal && (activeDeal.bundledAccessories || []).length > 0);
    const accPrepPassed = !needAccPrep || accPreps.some((p) => p.qcStatus === 'QC_PASSED');

    let step1State = 'done';
    if (appraisal) {
      if (appraisal.approvalStatus === 'APPROVED') step1State = 'done';
      else if (appraisal.approvalStatus === 'REJECTED') step1State = 'error';
      else step1State = 'active';
    }

    let step2State = 'pending';
    if (anyPrepFailed) step2State = 'error';
    else if (basePrepPassed && accPrepPassed) step2State = 'done';
    else if (preps.length > 0 || vehicle.status === 'IN_PREP') step2State = 'active';

    let step3State = 'pending';
    if (activeDeal) {
      if (activeDeal.settlementStatus === 'PAYMENT_VERIFIED') step3State = 'done';
      else if (activeDeal.financeInfo?.financeStatus === 'REJECTED' || activeDeal.status === 'CANCELLED') step3State = 'error';
      else step3State = 'active';
    }

    let step4State = 'pending';
    if (vehicle.status === 'DELIVERED' || delivery?.confirmed) step4State = 'done';
    else if (deliveryLocks?.eligible || vehicle.status === 'READY_FOR_DELIVERY') step4State = 'active';

    const regStatus = vehicle.docsTracking?.registrationStatus || 'PENDING_DOC';
    const gbLoc = vehicle.docsTracking?.greenBookLocation || 'NOT_RECEIVED';
    let step5State = 'pending';
    if (regStatus === 'COMPLETED' || (regStatus === 'REGISTERED' && ['HANDED_TO_CUSTOMER', 'AT_FINANCE'].includes(gbLoc))) {
      step5State = 'done';
    } else if (['AT_DLT', 'TRANSFER_IN_PROGRESS'].includes(regStatus) || vehicle.status === 'DELIVERED') {
      step5State = 'active';
    }

    const steps = [
      {
        key: 'doc1',
        num: 1,
        label: 'อนุมัติซื้อ',
        subLabel: 'ใบที่ 1',
        state: step1State,
        date: appraisal?.approvedAt || vehicle.receivedAt || null,
        actor: appraisal?.approvedBy?.fullName || null,
        note: appraisal?.docNo || (vehicle.condition === 'NEW' ? 'รับเข้ารถใหม่' : ''),
      },
      {
        key: 'doc2',
        num: 2,
        label: 'เตรียมรถ & QC',
        subLabel: 'ใบที่ 2',
        state: step2State,
        date: basePrep?.qcPassedAt || null,
        actor: basePrep?.inspectedBy?.fullName || null,
        note: basePrep?.docNo || '',
      },
      {
        key: 'doc3',
        num: 3,
        label: 'การเงิน & รับเงิน',
        subLabel: 'ใบที่ 3',
        state: step3State,
        date: activeDeal?.verifiedAt || null,
        actor: activeDeal?.verifiedBy?.fullName || null,
        note: activeDeal?.docNo || '',
      },
      {
        key: 'doc4',
        num: 4,
        label: 'ส่งมอบรถ',
        subLabel: 'ใบที่ 4',
        state: step4State,
        date: delivery?.deliveryDate || delivery?.confirmedAt || null,
        actor: delivery?.deliveredBy?.fullName || null,
        note: delivery?.docNo || '',
      },
      {
        key: 'doc5',
        num: 5,
        label: 'ทะเบียน / โอนเล่ม',
        subLabel: 'หลังส่งมอบ',
        state: step5State,
        date: step5State === 'done' ? vehicle.updatedAt : null,
        actor: null,
        note: regStatus,
      },
    ];

    // Merge photos across lifecycle
    const photos = [];
    const pushPhotos = (arr, group) => {
      if (!Array.isArray(arr)) return;
      for (const p of arr) {
        if (!p || !p.fileId) continue;
        photos.push({
          fileId: p.fileId,
          caption: p.caption || group,
          group,
          uploadedAt: p.uploadedAt || null,
        });
      }
    };
    pushPhotos(vehicle.photos, 'รูปรถหลัก');
    pushPhotos(appraisal?.photos, `ใบประเมิน ${appraisal?.docNo || '(ใบที่ 1)'}`);
    for (const pr of preps) {
      pushPhotos(pr.beforePhotos, `ก่อนเตรียมรถ (${pr.docNo})`);
      pushPhotos(pr.afterPhotos, `หลังเตรียมรถ (${pr.docNo})`);
    }
    pushPhotos(delivery?.handoverPhotos, `วันส่งมอบ (${delivery?.docNo || 'ใบที่ 4'})`);

    // Cost & Profit breakdown — STRICTLY MANAGEMENT & ACCOUNTING ONLY
    let costBreakdown = null;
    if (canSeeProfit) {
      const c = vehicle.costSummary || {};
      const purchaseCost = round2(Number(c.purchaseCost || 0));
      const reconPartsCost = round2(Number(c.reconPartsCost || 0));
      const reconLaborCost = round2(Number(c.reconLaborCost || 0));
      const accessoryCost = round2(Number(c.accessoryCost || 0));
      const otherCost = round2(Number(c.otherCost || 0));
      const vehicleTotalCost = round2(purchaseCost + reconPartsCost + reconLaborCost + accessoryCost + otherCost);

      let bundledAccessoryCost = 0;
      let dealRevenue = round2(Number(vehicle.sellingPrice || 0));
      let revenueLabel = 'ราคาตั้งขาย (ยังไม่ปิดดีล)';
      let realized = false;

      if (activeDeal && activeDeal.status !== 'CANCELLED') {
        const bundleRev = (activeDeal.bundledAccessories || []).reduce(
          (s, b) => s + Number(b.totalPrice || Number(b.qty || 0) * Number(b.unitPrice || 0)),
          0
        );
        dealRevenue = round2(
          Number(activeDeal.costingSnapshot?.totalRevenue || 0) ||
            Number(activeDeal.vehiclePrice || 0) + bundleRev - Number(activeDeal.discountAmount || 0)
        );
        bundledAccessoryCost = round2(Number(activeDeal.costingSnapshot?.bundledAccessoryCost || 0));
        realized = activeDeal.status === 'COMPLETED' || vehicle.status === 'DELIVERED';
        revenueLabel = realized ? `ราคาขายจริง (${activeDeal.docNo})` : `ราคาตามดีล (${activeDeal.docNo})`;
      }

      let financeCommission = 0;
      let salesCommission = 0;
      let freebiesExpense = 0;
      if (isLedgerActive()) {
        const matchOr = [{ vehicleId: vehicle._id }];
        if (activeDeal) matchOr.push({ salesDealId: activeDeal._id });
        const jvs = await JournalEntry.find({ status: 'POSTED', $or: matchOr }).select('lines').lean();
        for (const jv of jvs) {
          for (const ln of jv.lines || []) {
            if (ln.accountCode === '4201') financeCommission += Number(ln.credit || 0) - Number(ln.debit || 0);
            if (ln.accountCode === '5202') salesCommission += Number(ln.debit || 0) - Number(ln.credit || 0);
            if (ln.accountCode === '5203') freebiesExpense += Number(ln.debit || 0) - Number(ln.credit || 0);
          }
        }
        financeCommission = round2(financeCommission);
        salesCommission = round2(salesCommission);
        freebiesExpense = round2(freebiesExpense);
      }

      const totalCostWithBundle = round2(vehicleTotalCost + bundledAccessoryCost);
      const netProfit = round2(dealRevenue + financeCommission - totalCostWithBundle - salesCommission - freebiesExpense);

      costBreakdown = {
        purchaseCost,
        reconPartsCost,
        reconLaborCost,
        accessoryCost,
        otherCost,
        vehicleTotalCost,
        bundledAccessoryCost,
        totalCostWithBundle,
        dealRevenue,
        revenueLabel,
        financeCommission,
        salesCommission,
        freebiesExpense,
        netProfit,
        realized,
        marginPct: dealRevenue > 0 ? round2((netProfit / dealRevenue) * 100) : 0,
      };
    }

    const agingThresholdDays = setting?.agingThresholdDays || DEFAULT_SHOP_PROFILE.agingThresholdDays;
    const agingDays = daysSince(vehicle.receivedAt || vehicle.createdAt);

    const safeDeals = deals.map((d) => ({
      _id: String(d._id),
      docNo: d.docNo,
      saleType: d.saleType,
      status: d.status,
      settlementStatus: d.settlementStatus,
      vehiclePrice: d.vehiclePrice,
      discountAmount: d.discountAmount,
      customerName: d.customerId?.fullName || '',
      customerPhone: d.customerId?.phone || '',
      salesPersonName: d.salesPersonId?.fullName || '',
      financeCompanyName: d.financeInfo?.financeCompanyId?.name || '',
      financeStatus: d.financeInfo?.financeStatus || 'NONE',
      monthlyPayment: d.financeInfo?.monthlyPayment || 0,
      termMonths: d.financeInfo?.termMonths || 0,
      bundledCount: (d.bundledAccessories || []).length,
      createdAt: d.createdAt,
    }));

    const payload = {
      vehicle: {
        ...vehicle,
        agingDays,
        agingThresholdDays,
      },
      steps,
      deliveryLocks,
      documents: {
        appraisal: maskPurchaseSummary(appraisal, restricted),
        preps: preps.map((p) => ({
          _id: String(p._id),
          docNo: p.docNo,
          prepType: p.prepType,
          qcStatus: p.qcStatus,
          inspectedByName: p.inspectedBy?.fullName || null,
          qcPassedAt: p.qcPassedAt || null,
          issuedPartsCount: (p.issuedParts || []).length,
          createdAt: p.createdAt,
        })),
        deals: safeDeals,
        activeDeal: safeDeals.find((d) => activeDeal && d._id === String(activeDeal._id)) || null,
        delivery: delivery
          ? {
              _id: String(delivery._id),
              docNo: delivery.docNo,
              deliveryDate: delivery.deliveryDate,
              receiverName: delivery.receiverName,
              deliveredByName: delivery.deliveredBy?.fullName || null,
              confirmed: delivery.confirmed,
            }
          : null,
        accountingDocs,
      },
      photos,
      ...(canSeeProfit ? { costBreakdown } : {}),
      canSeeProfit,
    };

    const finalData = sanitizeForRole(payload, role);
    if (restricted) {
      delete finalData.costBreakdown;
    }

    res.json({ success: true, data: finalData });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getMyTasks,
  globalSearch,
  getVehicleOverview,
};
