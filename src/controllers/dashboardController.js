const Vehicle = require('../models/Vehicle');
const Product = require('../models/Product');
const PurchaseAppraisal = require('../models/PurchaseAppraisal');
const VehiclePrep = require('../models/VehiclePrep');
const SalesDeal = require('../models/SalesDeal');
const ServiceJob = require('../models/ServiceJob');
const PartRequisition = require('../models/PartRequisition');
const AccountingDoc = require('../models/AccountingDoc');
const StockMovement = require('../models/StockMovement');
const Setting = require('../models/Setting');
const { DEFAULT_SHOP_PROFILE, ROLES } = require('../config/constants');
const {
  aggregateAccountTotals,
  isLedgerActive,
  getThailandMonthStr,
  parseThailandDateStart,
} = require('../services/ledgerService');
const { round2 } = require('../utils/finance');

async function getDashboard(req, res, next) {
  try {
    const role = req.user.role;
    const canSeeFinancials = [ROLES.MANAGEMENT, ROLES.ACCOUNTING].includes(role);
    const settings =
      (await Setting.findOne({ key: 'SHOP_PROFILE' }).lean()) || DEFAULT_SHOP_PROFILE;
    const agingDays = settings.agingThresholdDays || 45;
    const agingCutoff = new Date(Date.now() - agingDays * 86400000);

    const startOfMonth = parseThailandDateStart(`${getThailandMonthStr()}-01`);

    const [
      vehicleStatusAgg,
      agingVehicles,
      lowStockProducts,
      pendingAppraisals,
      pendingDiscounts,
      pendingStockAdjusts,
      pendingVoidDocs,
      openPreps,
      activeJobsAgg,
      pendingRequisitionsCount,
      recentDeals,
    ] = await Promise.all([
      Vehicle.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      Vehicle.find({
        status: { $in: ['READY_FOR_SALE', 'IN_PREP', 'WAIT_RECEIVING'] },
        receivedAt: { $lte: agingCutoff },
      })
        .select('vin brand modelSnapshot color condition status receivedAt sellingPrice')
        .sort({ receivedAt: 1 })
        .limit(10)
        .lean(),
      Product.find({
        isActive: true,
        $expr: { $lte: ['$sellableQty', '$reorderPoint'] },
      })
        .select('sku name category sellableQty reorderPoint unit')
        .sort({ sellableQty: 1 })
        .limit(12)
        .lean(),
      PurchaseAppraisal.countDocuments({ approvalStatus: 'PENDING' }),
      SalesDeal.countDocuments({ status: 'ACTIVE', discountApprovalStatus: 'PENDING' }),
      StockMovement.countDocuments({ type: 'AUDIT_ADJUST', approvalStatus: 'PENDING' }),
      AccountingDoc.countDocuments({ 'voidRequest.status': 'PENDING', status: { $ne: 'VOID' } }),
      VehiclePrep.countDocuments({ qcStatus: { $in: ['IN_PROGRESS', 'QC_FAILED'] } }),
      ServiceJob.aggregate([
        { $match: { status: { $nin: ['COMPLETED', 'CANCELLED'] } } },
        { $group: { _id: '$jobType', count: { $sum: 1 } } },
      ]),
      PartRequisition.countDocuments({ status: 'PENDING' }),
      SalesDeal.find({ status: { $ne: 'CANCELLED' } })
        .populate('customerId', 'fullName phone')
        .populate('vehicleId', 'brand modelSnapshot color vin condition status')
        .sort({ createdAt: -1 })
        .limit(6)
        .lean(),
    ]);

    const vehicleCounts = {};
    for (const row of vehicleStatusAgg) {
      vehicleCounts[row._id] = row.count;
    }

    const jobsByType = {};
    for (const row of activeJobsAgg) {
      jobsByType[row._id] = row.count;
    }

    const data = {
      vehicleSummary: {
        readyForSale: vehicleCounts.READY_FOR_SALE || 0,
        inPrep: (vehicleCounts.IN_PREP || 0) + (vehicleCounts.WAIT_RECEIVING || 0),
        reservedOrFinance:
          (vehicleCounts.RESERVED || 0) +
          (vehicleCounts.FINANCE_PENDING || 0) +
          (vehicleCounts.FINANCE_APPROVED || 0),
        readyForDelivery: vehicleCounts.READY_FOR_DELIVERY || 0,
        delivered: vehicleCounts.DELIVERED || 0,
        byStatus: vehicleCounts,
      },
      agingThresholdDays: agingDays,
      agingVehicles: agingVehicles.map((v) => ({
        ...v,
        agingDays: Math.floor((Date.now() - new Date(v.receivedAt).getTime()) / 86400000),
      })),
      lowStockProducts,
      openPrepsCount: openPreps,
      pendingRequisitionsCount,
      serviceJobsSummary: {
        repair: jobsByType.REPAIR || 0,
        tuning: jobsByType.TUNING || 0,
        claim: jobsByType.CLAIM || 0,
        totalActive: (jobsByType.REPAIR || 0) + (jobsByType.TUNING || 0) + (jobsByType.CLAIM || 0),
      },
      pendingApprovals: {
        appraisals: pendingAppraisals,
        discounts: pendingDiscounts,
        stockAdjusts: pendingStockAdjusts,
        voidDocs: pendingVoidDocs,
        total: pendingAppraisals + pendingDiscounts + pendingStockAdjusts + pendingVoidDocs,
      },
      recentDeals: recentDeals.map((d) => ({
        _id: d._id,
        docNo: d.docNo,
        customerName: d.customerId?.fullName || '-',
        vehicleLabel: d.vehicleId
          ? `${d.vehicleId.brand} ${d.vehicleId.modelSnapshot?.modelName || ''} (${d.vehicleId.color})`
          : '-',
        saleType: d.saleType,
        financeStatus: d.financeInfo?.financeStatus,
        settlementStatus: d.settlementStatus,
        status: d.status,
        vehiclePrice: d.vehiclePrice,
        createdAt: d.createdAt,
        ...(canSeeFinancials ? { netProfit: d.costingSnapshot?.netProfit || 0 } : {}),
      })),
    };

    if (canSeeFinancials) {
      const [monthDeals, arFinanceAgg, apSupplierAgg, arClaimAgg, stockVehicles] =
        await Promise.all([
          SalesDeal.find({
            status: { $ne: 'CANCELLED' },
            createdAt: { $gte: startOfMonth },
          })
            .select('costingSnapshot settlementStatus status')
            .lean(),
          AccountingDoc.aggregate([
            { $match: { docType: 'AR_FINANCE', status: { $in: ['UNPAID', 'PARTIAL'] } } },
            {
              $group: {
                _id: null,
                outstanding: { $sum: { $subtract: ['$grandTotal', '$paidAmount'] } },
                count: { $sum: 1 },
              },
            },
          ]),
          AccountingDoc.aggregate([
            { $match: { docType: 'AP_SUPPLIER', status: { $in: ['UNPAID', 'PARTIAL'] } } },
            {
              $group: {
                _id: null,
                outstanding: { $sum: { $subtract: ['$grandTotal', '$paidAmount'] } },
                count: { $sum: 1 },
              },
            },
          ]),
          AccountingDoc.aggregate([
            { $match: { docType: 'AR_CLAIM', status: { $in: ['UNPAID', 'PARTIAL'] } } },
            {
              $group: {
                _id: null,
                outstanding: { $sum: { $subtract: ['$grandTotal', '$paidAmount'] } },
                count: { $sum: 1 },
              },
            },
          ]),
          Vehicle.find({
            status: {
              $in: ['WAIT_RECEIVING', 'IN_PREP', 'READY_FOR_SALE', 'RESERVED', 'FINANCE_PENDING', 'FINANCE_APPROVED', 'READY_FOR_DELIVERY'],
            },
          })
            .select('costSummary.totalCost')
            .lean(),
        ]);

      const monthlyRevenue = monthDeals.reduce(
        (sum, d) => sum + Number(d.costingSnapshot?.totalRevenue || 0),
        0
      );
      const monthlyProfit = monthDeals.reduce(
        (sum, d) => sum + Number(d.costingSnapshot?.netProfit || 0),
        0
      );
      const vehicleInventoryValue = stockVehicles.reduce(
        (sum, v) => sum + Number(v.costSummary?.totalCost || 0),
        0
      );

      let ledgerSummary = null;
      if (isLedgerActive()) {
        try {
          const [balMap, activeParts] = await Promise.all([
            aggregateAccountTotals(),
            Product.find({ isActive: true }).select('sellableQty claimQty avgCost').lean(),
          ]);
          const getB = (code, nb) => {
            const t = balMap.get(code) || { debit: 0, credit: 0 };
            return nb === 'DEBIT' ? round2(t.debit - t.credit) : round2(t.credit - t.debit);
          };
          const cash1101 = getB('1101', 'DEBIT');
          const bank1102 = getB('1102', 'DEBIT');
          const deposits2201 = getB('2201', 'CREDIT');
          const ownerDrawings3201 = getB('3201', 'DEBIT');
          const partsInventoryValue = round2(
            activeParts.reduce(
              (s, p) => s + Math.max(0, Number(p.sellableQty || 0) + Number(p.claimQty || 0)) * Number(p.avgCost || 0),
              0
            )
          );
          ledgerSummary = {
            cash1101,
            bank1102,
            totalCash: round2(cash1101 + bank1102),
            deposits2201,
            freeCashAfterDeposits: round2(cash1101 + bank1102 - deposits2201),
            ownerDrawings3201,
            partsInventoryValue,
          };
        } catch {
          ledgerSummary = null;
        }
      }

      data.financials = {
        monthlyDealsCount: monthDeals.length,
        monthlyRevenue,
        monthlyProfit,
        vehicleInventoryValue,
        arFinanceOutstanding: arFinanceAgg[0]?.outstanding || 0,
        arFinanceCount: arFinanceAgg[0]?.count || 0,
        apSupplierOutstanding: apSupplierAgg[0]?.outstanding || 0,
        apSupplierCount: apSupplierAgg[0]?.count || 0,
        arClaimOutstanding: arClaimAgg[0]?.outstanding || 0,
        arClaimCount: arClaimAgg[0]?.count || 0,
        ledgerSummary,
      };
    }

    return res.json({ success: true, data });
  } catch (err) {
    next(err);
  }
}

module.exports = { getDashboard };
