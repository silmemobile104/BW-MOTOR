const express = require('express');
const mongoose = require('mongoose');
const { requireAuth } = require('../middlewares/auth');
const { authorizeRoles, authorizeMenus } = require('../middlewares/rbac');
const { upload } = require('../middlewares/upload');
const { ROLES } = require('../config/constants');
const { getDriveStatus } = require('../services/driveService');

const authCtrl = require('../controllers/authController');
const fileCtrl = require('../controllers/fileController');
const dashCtrl = require('../controllers/dashboardController');
const masterCtrl = require('../controllers/masterController');
const vehicleCtrl = require('../controllers/vehicleController');
const productCtrl = require('../controllers/productController');
const purchaseCtrl = require('../controllers/purchaseController');
const prepCtrl = require('../controllers/prepController');
const salesCtrl = require('../controllers/salesController');
const deliveryCtrl = require('../controllers/deliveryController');
const jobCtrl = require('../controllers/serviceJobController');
const serviceCatalogCtrl = require('../controllers/serviceCatalogController');
const partReqCtrl = require('../controllers/partRequisitionController');
const accCtrl = require('../controllers/accountingController');
const ledgerCtrl = require('../controllers/ledgerController');
const approvalCtrl = require('../controllers/approvalController');
const auditCtrl = require('../controllers/auditController');
const permCtrl = require('../controllers/permissionController');
const workspaceCtrl = require('../controllers/workspaceController');

const router = express.Router();
const ALL_ROLES = Object.values(ROLES);

// --- Health Check (Public: Server + MongoDB + Storage status) ---
router.get('/health', (req, res) => {
  const stateMap = { 0: 'disconnected', 1: 'connected', 2: 'connecting', 3: 'disconnecting' };
  const readyState = mongoose.connection.readyState;
  const dbConnected = readyState === 1;
  const drive = getDriveStatus();
  const payload = {
    success: true,
    service: 'BW MOTOR DMS & ERP',
    timestamp: new Date().toISOString(),
    database: {
      connected: dbConnected,
      status: stateMap[readyState] || 'unknown',
      readyState,
    },
    storage: {
      mode: drive.mode,
      configured: drive.configured,
    },
  };
  if (req.query.strict === 'true' && !dbConnected) {
    return res.status(503).json({ ...payload, success: false });
  }
  return res.json(payload);
});

// --- Auth Routes ---
router.post('/auth/login', authCtrl.login);
router.post('/auth/logout', requireAuth, authCtrl.logout);
router.get('/auth/me', requireAuth, authCtrl.me);
router.post('/auth/change-password', requireAuth, authCtrl.changePassword);

// All routes below require valid JWT Cookie
router.use(requireAuth);

// --- Files (Google Drive / MongoDB Fallback Proxy) ---
router.get('/files/status', fileCtrl.storageStatus);
router.post('/files/upload', upload.array('files', 10), fileCtrl.uploadFiles);
router.get('/files/:fileId', fileCtrl.getFile);

// --- Dashboard & Workspace (My Tasks / Global Search) ---
router.get('/dashboard', authorizeMenus('dashboard'), dashCtrl.getDashboard);
router.get('/workspace/my-tasks', authorizeRoles(...ALL_ROLES), workspaceCtrl.getMyTasks);
router.get('/workspace/global-search', authorizeRoles(...ALL_ROLES), workspaceCtrl.globalSearch);

// --- Role-Menu Permissions Management (MANAGEMENT ONLY) ---
router.get('/permissions', authorizeRoles(ROLES.MANAGEMENT), permCtrl.getPermissions);
router.put('/permissions', authorizeRoles(ROLES.MANAGEMENT), permCtrl.updatePermissions);
router.post('/permissions/reset', authorizeRoles(ROLES.MANAGEMENT), permCtrl.resetPermissions);

// --- Master Data & Settings ---
router.get('/settings', authorizeRoles(...ALL_ROLES), masterCtrl.getSettings);
router.put('/settings', authorizeRoles(ROLES.MANAGEMENT), masterCtrl.updateSettings);

router.get('/users/mechanics', authorizeRoles(...ALL_ROLES), masterCtrl.listMechanics);
router.get('/users', authorizeMenus('employees'), masterCtrl.listUsers);
router.post('/users', authorizeMenus('employees'), masterCtrl.createUser);
router.put('/users/:id', authorizeMenus('employees'), masterCtrl.updateUser);

router.get('/service-catalog', authorizeRoles(...ALL_ROLES), serviceCatalogCtrl.listServiceCatalog);
router.post(
  '/service-catalog',
  authorizeMenus('masters', 'service-jobs', 'accounting'),
  serviceCatalogCtrl.createServiceCatalogItem
);
router.put(
  '/service-catalog/:id',
  authorizeMenus('masters', 'service-jobs', 'accounting'),
  serviceCatalogCtrl.updateServiceCatalogItem
);

router.get('/bike-models', authorizeRoles(...ALL_ROLES), masterCtrl.listBikeModels);
router.post('/bike-models', authorizeMenus('masters', 'purchasing'), masterCtrl.createBikeModel);
router.put('/bike-models/:id', authorizeMenus('masters', 'purchasing'), masterCtrl.updateBikeModel);

router.get('/finance-companies', authorizeRoles(...ALL_ROLES), masterCtrl.listFinanceCompanies);
router.post(
  '/finance-companies',
  authorizeMenus('masters', 'accounting'),
  masterCtrl.createFinanceCompany
);
router.put(
  '/finance-companies/:id',
  authorizeMenus('masters', 'accounting'),
  masterCtrl.updateFinanceCompany
);

router.get('/customers', authorizeRoles(...ALL_ROLES), masterCtrl.listCustomers);
router.post(
  '/customers',
  authorizeMenus('members', 'masters', 'purchasing', 'sales', 'pos', 'service-jobs', 'accounting'),
  masterCtrl.createCustomer
);
router.put(
  '/customers/:id',
  authorizeMenus('members', 'masters', 'purchasing', 'sales', 'pos', 'service-jobs', 'accounting'),
  masterCtrl.updateCustomer
);

router.get(
  '/suppliers',
  authorizeMenus('masters', 'purchasing', 'inventory', 'accounting'),
  masterCtrl.listSuppliers
);
router.post('/suppliers', authorizeMenus('masters', 'purchasing', 'accounting'), masterCtrl.createSupplier);
router.put('/suppliers/:id', authorizeMenus('masters', 'purchasing', 'accounting'), masterCtrl.updateSupplier);

// --- Vehicles (คลังรถรายคัน) ---
router.get(
  '/vehicles',
  authorizeMenus('vehicles', 'sales', 'inspection', 'deliveries', 'purchasing', 'dashboard'),
  vehicleCtrl.listVehicles
);
router.get(
  '/vehicles/:id/overview',
  authorizeMenus('vehicles', 'sales', 'inspection', 'deliveries', 'purchasing', 'accounting'),
  workspaceCtrl.getVehicleOverview
);
router.get(
  '/vehicles/:id',
  authorizeMenus('vehicles', 'sales', 'inspection', 'deliveries', 'purchasing'),
  vehicleCtrl.getVehicleDetail
);
router.put('/vehicles/:id', authorizeMenus('vehicles'), vehicleCtrl.updateVehicle);
router.post('/vehicles/:id/photos', authorizeMenus('vehicles', 'inspection'), vehicleCtrl.addVehiclePhotos);

// --- Products & Stock Movements (คลังอะไหล่ / ชุดแต่ง / ผลิตภัณฑ์ดูแลรถ) ---
router.get(
  '/products',
  authorizeMenus('inventory', 'pos', 'sales', 'purchasing', 'inspection', 'service-jobs', 'part-requisitions'),
  productCtrl.listProducts
);
router.post('/products', authorizeMenus('inventory', 'purchasing'), productCtrl.createProduct);
router.put('/products/:id', authorizeMenus('inventory', 'purchasing'), productCtrl.updateProduct);
router.get(
  '/products/movements',
  authorizeMenus('inventory', 'purchasing', 'accounting', 'approvals'),
  productCtrl.listStockMovements
);
router.post('/products/:id/move-bucket', authorizeMenus('inventory'), productCtrl.moveStockBucket);
router.post('/products/:id/audit-adjust', authorizeMenus('inventory'), productCtrl.requestStockAuditAdjust);

// --- Document 1: Purchase Appraisals & POs (ใบที่ 1 + PO) ---
router.get(
  '/purchases',
  authorizeMenus('purchasing', 'inspection', 'sales', 'accounting', 'approvals'),
  purchaseCtrl.listPurchases
);
router.get(
  '/purchases/:id',
  authorizeMenus('purchasing', 'inspection', 'sales', 'accounting', 'approvals'),
  purchaseCtrl.getPurchase
);
router.post('/purchases', authorizeMenus('purchasing', 'sales'), purchaseCtrl.createPurchase);
router.put('/purchases/:id/inspection', authorizeMenus('inspection'), purchaseCtrl.submitInspection);
router.put('/purchases/:id/pricing', authorizeMenus('purchasing'), purchaseCtrl.submitPricing);
router.post('/purchases/:id/receive', authorizeMenus('purchasing', 'inventory'), purchaseCtrl.receivePurchase);

// --- Document 2: Vehicle Preps & QC (ใบที่ 2) ---
router.get(
  '/preps',
  authorizeMenus('inspection', 'vehicles', 'deliveries', 'sales', 'purchasing', 'part-requisitions'),
  prepCtrl.listPreps
);
router.get(
  '/preps/:id',
  authorizeMenus('inspection', 'vehicles', 'deliveries', 'sales', 'purchasing', 'part-requisitions'),
  prepCtrl.getPrep
);
router.post('/preps', authorizeMenus('inspection', 'inventory', 'sales'), prepCtrl.createPrep);
router.put('/preps/:id', authorizeMenus('inspection', 'inventory'), prepCtrl.updatePrep);
router.post('/preps/:id/issue-part', authorizeMenus('inspection', 'inventory'), prepCtrl.issuePartToPrep);
router.put('/preps/:id/labor-cost', authorizeMenus('inspection', 'accounting', 'purchasing'), prepCtrl.updatePrepLaborCost);
router.post('/preps/:id/labor-items', authorizeMenus('inspection', 'accounting', 'purchasing'), prepCtrl.addPrepLaborItem);
router.delete('/preps/:id/labor-items/:itemId', authorizeMenus('inspection', 'accounting', 'purchasing'), prepCtrl.deletePrepLaborItem);
router.put('/preps/:id/qc', authorizeMenus('inspection'), prepCtrl.submitQC);

// --- Document 3: Sales Deals, External Finance & POS (งานขาย + ใบที่ 3 + POS) ---
router.post('/sales/calculate-finance', authorizeMenus('sales', 'accounting'), salesCtrl.calculateFinancePreview);
router.post('/sales/pos', authorizeMenus('pos'), salesCtrl.createPosSale);
router.get(
  '/sales',
  authorizeMenus('sales', 'deliveries', 'accounting', 'approvals', 'vehicles'),
  salesCtrl.listDeals
);
router.get(
  '/sales/:id',
  authorizeMenus('sales', 'deliveries', 'accounting', 'approvals', 'vehicles'),
  salesCtrl.getDeal
);
router.post('/sales', authorizeMenus('sales'), salesCtrl.createDeal);
router.put('/sales/:id/finance', authorizeMenus('sales', 'accounting'), salesCtrl.updateFinanceStatus);
router.post('/sales/:id/payments', authorizeMenus('sales', 'accounting'), salesCtrl.addDealPayment);
router.put('/sales/:id/payments/:paymentId', authorizeMenus('sales', 'accounting'), salesCtrl.updateDealPayment);
router.delete('/sales/:id/payments/:paymentId', authorizeMenus('sales', 'accounting'), salesCtrl.deleteDealPayment);
router.put('/sales/:id/verify-settlement', authorizeMenus('accounting'), salesCtrl.verifySettlement);
router.put('/sales/:id/cancel', authorizeMenus('sales'), salesCtrl.cancelDeal);

// --- Document 4: Deliveries (ใบที่ 4 - Hard Lock #3 & #4) ---
router.get('/deliveries/check/:dealId', authorizeMenus('deliveries', 'sales'), deliveryCtrl.checkDealEligibility);
router.get('/deliveries', authorizeMenus('deliveries', 'sales', 'vehicles', 'accounting'), deliveryCtrl.listDeliveries);
router.get('/deliveries/:id', authorizeMenus('deliveries', 'sales', 'vehicles', 'accounting'), deliveryCtrl.getDelivery);
router.post('/deliveries', authorizeMenus('deliveries'), deliveryCtrl.createDelivery);

// --- Service Jobs (ศูนย์บริการ & ใบงานช่าง: ซ่อม / แต่ง / เคลม) ---
router.get('/service-jobs', authorizeMenus('service-jobs', 'part-requisitions', 'accounting', 'inventory'), jobCtrl.listJobs);
router.get('/service-jobs/:id', authorizeMenus('service-jobs', 'part-requisitions', 'accounting', 'inventory'), jobCtrl.getJob);
router.post('/service-jobs', authorizeMenus('service-jobs'), jobCtrl.createJob);
router.put('/service-jobs/:id', authorizeMenus('service-jobs'), jobCtrl.updateJob);
router.post('/service-jobs/:id/issue-part', authorizeMenus('service-jobs', 'inventory'), jobCtrl.issuePartToJob);
router.put('/service-jobs/:id/qc', authorizeMenus('service-jobs', 'inspection'), jobCtrl.qcServiceJob);
router.post('/service-jobs/:id/bill', authorizeMenus('service-jobs', 'accounting'), jobCtrl.billServiceJob);

// --- Part Requisitions (ใบเบิกอะไหล่: ช่างขอเบิก -> ฝ่ายสต็อกอนุมัติจ่ายตัดสต็อก) ---
router.get(
  '/part-requisitions',
  authorizeMenus('part-requisitions', 'service-jobs', 'inspection', 'inventory', 'accounting'),
  partReqCtrl.listRequisitions
);
router.get(
  '/part-requisitions/:id',
  authorizeMenus('part-requisitions', 'service-jobs', 'inspection', 'inventory', 'accounting'),
  partReqCtrl.getRequisition
);
router.post(
  '/part-requisitions',
  authorizeMenus('part-requisitions', 'service-jobs', 'inspection', 'inventory'),
  partReqCtrl.createRequisition
);
router.post(
  '/part-requisitions/:id/issue',
  authorizeMenus('part-requisitions', 'inventory'),
  partReqCtrl.issueRequisition
);
router.put(
  '/part-requisitions/:id/reject',
  authorizeMenus('part-requisitions', 'inventory'),
  partReqCtrl.rejectRequisition
);
router.put(
  '/part-requisitions/:id/cancel',
  authorizeMenus('part-requisitions', 'service-jobs', 'inspection'),
  partReqCtrl.cancelRequisition
);

// --- Accounting & Finance (เอกสารบัญชี, ภาษี VAT, AR/AP, PV, Daily Recon, P&L) ---
router.get('/accounting/reconciliation', authorizeMenus('accounting'), accCtrl.getDailyReconciliation);
router.get('/accounting/unit-profit', authorizeMenus('accounting'), accCtrl.getUnitProfitReport);
router.get('/accounting/vat-report', authorizeMenus('accounting'), accCtrl.getVatReport);
router.get('/accounting/deals-verification', authorizeMenus('accounting'), accCtrl.listDealsVerification);
router.get('/accounting', authorizeMenus('accounting', 'sales'), accCtrl.listDocs);
router.get('/accounting/:id', authorizeMenus('accounting', 'sales', 'pos', 'service-jobs'), accCtrl.getDoc);
router.post('/accounting', authorizeMenus('accounting'), accCtrl.createDoc);
router.post('/accounting/from-deal', authorizeMenus('accounting'), accCtrl.issueInvoiceFromDeal);
router.post('/accounting/:id/settlement', authorizeMenus('accounting'), accCtrl.recordSettlement);
router.put('/accounting/:id/void', authorizeMenus('accounting'), accCtrl.voidDoc);
router.delete('/accounting/:id', authorizeRoles(...ALL_ROLES), accCtrl.blockDeleteDoc);

// --- Double-Entry Ledger, Chart of Accounts, Financial Statements & Executive Reports (MANAGEMENT & ACCOUNTING ONLY) ---
const requireFinanceRole = authorizeRoles(ROLES.MANAGEMENT, ROLES.ACCOUNTING);
const requireFinanceMenu = authorizeMenus('accounting', 'financial-reports');

router.get('/ledger/accounts', requireFinanceRole, requireFinanceMenu, ledgerCtrl.listAccounts);
router.post('/ledger/accounts/seed', authorizeRoles(ROLES.MANAGEMENT), ledgerCtrl.seedAccountsEndpoint);
router.post('/ledger/accounts', requireFinanceRole, requireFinanceMenu, ledgerCtrl.createAccount);
router.put('/ledger/accounts/:id', requireFinanceRole, requireFinanceMenu, ledgerCtrl.updateAccount);
router.delete('/ledger/accounts/:id', requireFinanceRole, requireFinanceMenu, ledgerCtrl.deleteAccount);
router.get('/ledger/accounts/:code/gl', requireFinanceRole, requireFinanceMenu, ledgerCtrl.getAccountLedger);

router.get('/ledger/entries', requireFinanceRole, requireFinanceMenu, ledgerCtrl.listEntries);
router.get('/ledger/entries/:id', requireFinanceRole, requireFinanceMenu, ledgerCtrl.getEntry);
router.post('/ledger/entries', requireFinanceRole, requireFinanceMenu, ledgerCtrl.createManualEntry);
router.put('/ledger/entries/:id/void', requireFinanceRole, requireFinanceMenu, ledgerCtrl.voidEntry);
router.delete('/ledger/entries/:id', authorizeRoles(...ALL_ROLES), ledgerCtrl.blockDeleteEntry);

router.post('/ledger/expenses', requireFinanceRole, requireFinanceMenu, ledgerCtrl.recordExpense);
router.post('/ledger/finance-commission', requireFinanceRole, requireFinanceMenu, ledgerCtrl.recordFinanceCommission);
router.post('/ledger/equity', requireFinanceRole, requireFinanceMenu, ledgerCtrl.recordEquity);

router.get('/ledger/reports/pnl', requireFinanceRole, requireFinanceMenu, ledgerCtrl.getProfitAndLoss);
router.get('/ledger/reports/balance-sheet', requireFinanceRole, requireFinanceMenu, ledgerCtrl.getBalanceSheet);
router.get('/ledger/reports/trial-balance', requireFinanceRole, requireFinanceMenu, ledgerCtrl.getTrialBalance);
router.get('/ledger/reports/executive', requireFinanceRole, requireFinanceMenu, ledgerCtrl.getExecutiveReports);

// --- Management Approval Center ---
router.get('/approvals', authorizeMenus('approvals'), approvalCtrl.getPendingApprovals);
router.put('/approvals/purchases/:id', authorizeMenus('approvals'), approvalCtrl.decidePurchaseApproval);
router.put('/approvals/discounts/:id', authorizeMenus('approvals'), approvalCtrl.decideDiscountApproval);
router.put('/approvals/stock-adjusts/:id', authorizeMenus('approvals'), approvalCtrl.decideStockAdjustApproval);
router.put('/approvals/void-docs/:id', authorizeMenus('approvals'), approvalCtrl.decideVoidDocApproval);

// --- Audit Logs ---
router.get('/audit-logs', authorizeMenus('audit-logs'), auditCtrl.listAuditLogs);

module.exports = router;
