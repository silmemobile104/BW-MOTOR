const SalesDeal = require('../models/SalesDeal');
const Vehicle = require('../models/Vehicle');
const VehiclePrep = require('../models/VehiclePrep');
const Product = require('../models/Product');
const Customer = require('../models/Customer');
const FinanceCompany = require('../models/FinanceCompany');
const PurchaseAppraisal = require('../models/PurchaseAppraisal');
const StockMovement = require('../models/StockMovement');
const AccountingDoc = require('../models/AccountingDoc');
const Setting = require('../models/Setting');
const { DEFAULT_SHOP_PROFILE } = require('../config/constants');
const { generateDocNo } = require('../utils/counter');
const { calculateFinance, calculateVAT, round2 } = require('../utils/finance');
const { sanitizeForRole } = require('../utils/sanitize');
const { refreshDealCostingSnapshot } = require('../services/costingService');
const { logAudit } = require('../utils/audit');
const { hasAnyMenuPermission } = require('../services/permissionService');
const {
  postDealPayment,
  voidDealPaymentEntries,
  postPosSale,
} = require('../services/ledgerService');
const { createError } = require('../middlewares/errorHandler');

async function listDeals(req, res, next) {
  try {
    const { status, saleType, financeStatus, settlementStatus, search, page = 1, limit = 30 } =
      req.query;
    const filter = {};
    if (status) filter.status = status;
    if (saleType) filter.saleType = saleType;
    if (financeStatus) filter['financeInfo.financeStatus'] = financeStatus;
    if (settlementStatus) filter.settlementStatus = settlementStatus;

    if (search) {
      const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(escaped, 'i');
      const [custIds, vehIds] = await Promise.all([
        Customer.find({ $or: [{ fullName: rx }, { phone: rx }] }).select('_id').lean(),
        Vehicle.find({ $or: [{ vin: rx }, { licensePlate: rx }, { 'modelSnapshot.modelName': rx }] })
          .select('_id')
          .lean(),
      ]);
      filter.$or = [
        { docNo: rx },
        { customerId: { $in: custIds.map((c) => c._id) } },
        { vehicleId: { $in: vehIds.map((v) => v._id) } },
      ];
    }

    const skip = (Number(page) - 1) * Number(limit);
    const [items, total, aggRows] = await Promise.all([
      SalesDeal.find(filter)
        .populate('customerId', 'fullName phone idCardOrTaxId')
        .populate('vehicleId', 'vin engineNo brand modelSnapshot color condition status licensePlate year')
        .populate('financeInfo.financeCompanyId', 'name')
        .populate('salesPersonId', 'fullName')
        .populate('verifiedBy', 'fullName')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .lean(),
      SalesDeal.countDocuments(filter),
      SalesDeal.aggregate([
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            active: { $sum: { $cond: [{ $eq: ['$status', 'ACTIVE'] }, 1, 0] } },
            financePending: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$status', 'ACTIVE'] },
                      { $eq: ['$saleType', 'FINANCE'] },
                      { $in: ['$financeInfo.financeStatus', ['NONE', 'SUBMITTED']] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            settlementPending: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$status', 'ACTIVE'] },
                      { $ne: ['$settlementStatus', 'PAYMENT_VERIFIED'] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            verifiedReady: {
              $sum: {
                $cond: [
                  {
                    $and: [
                      { $eq: ['$status', 'ACTIVE'] },
                      { $eq: ['$settlementStatus', 'PAYMENT_VERIFIED'] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            completed: { $sum: { $cond: [{ $eq: ['$status', 'COMPLETED'] }, 1, 0] } },
          },
        },
      ]),
    ]);

    const agg = aggRows[0] || {};
    const summary = {
      total: agg.total || 0,
      active: agg.active || 0,
      financePending: agg.financePending || 0,
      settlementPending: agg.settlementPending || 0,
      verifiedReady: agg.verifiedReady || 0,
      completed: agg.completed || 0,
    };

    res.json({
      success: true,
      data: sanitizeForRole(items, req.user.role),
      total,
      page: Number(page),
      limit: Number(limit),
      summary,
    });
  } catch (err) {
    next(err);
  }
}

async function getDeal(req, res, next) {
  try {
    const deal = await SalesDeal.findById(req.params.id)
      .populate('customerId')
      .populate('vehicleId')
      .populate('financeInfo.financeCompanyId')
      .populate('tradeInAppraisalId', 'docNo vehicleInfo requestedBuyPrice approvalStatus')
      .populate('salesPersonId', 'fullName')
      .populate('verifiedBy', 'fullName')
      .populate('discountApprovedBy', 'fullName')
      .populate('payments.verifiedBy', 'fullName')
      .lean();
    if (!deal) throw createError(404, 'ไม่พบใบจอง/รายการขาย (ใบที่ 3)');

    const preps = await VehiclePrep.find({ vehicleId: deal.vehicleId?._id })
      .select('docNo prepType qcStatus qcPassedAt')
      .lean();

    res.json({
      success: true,
      data: sanitizeForRole({ ...deal, relatedPreps: preps }, req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function calculateFinancePreview(req, res, next) {
  try {
    const {
      vehiclePrice = 0,
      bundledAccessoriesTotal = 0,
      discountAmount = 0,
      downPayment = 0,
      tradeInValue = 0,
      financeCompanyId,
      condition = 'NEW',
      termMonths = 36,
      flatRateMonthly,
      fee,
    } = req.body;

    let rate = flatRateMonthly !== undefined ? Number(flatRateMonthly) : 1.5;
    let calcFee = fee !== undefined ? Number(fee) : 0;

    if (financeCompanyId && flatRateMonthly === undefined) {
      const fc = await FinanceCompany.findById(financeCompanyId).lean();
      if (fc) {
        const matched = (fc.rateTables || []).find(
          (r) => r.condition === condition && Number(r.termMonths) === Number(termMonths)
        );
        if (matched) {
          rate = matched.flatRateMonthly;
          calcFee = matched.fee || 0;
        }
      }
    }

    const result = calculateFinance({
      vehiclePrice,
      bundledAccessoriesTotal,
      discountAmount,
      downPayment,
      tradeInValue,
      flatRateMonthly: rate,
      termMonths,
      fee: calcFee,
    });

    res.json({
      success: true,
      data: { ...result, flatRateMonthly: rate, termMonths: Number(termMonths) },
    });
  } catch (err) {
    next(err);
  }
}

async function createDeal(req, res, next) {
  try {
    const {
      customerId,
      vehicleId,
      saleType,
      vehiclePrice,
      bundledAccessories = [],
      freebies = [],
      discountAmount = 0,
      discountReason = '',
      tradeInAppraisalId,
      tradeInValue = 0,
      financeInfo = {},
      initialBookingAmount = 0,
      initialPaymentMethod = 'TRANSFER',
      initialPaymentRef = '',
      initialSlipFileId = '',
      reservationDays,
      note = '',
    } = req.body;

    const vehicle = await Vehicle.findById(vehicleId);
    if (!vehicle) throw createError(404, 'ไม่พบรถที่เลือกในระบบ');

    // HARD LOCK #2: Must be READY_FOR_SALE (passed Doc 1 approval + Doc 2 QC)
    if (vehicle.status !== 'READY_FOR_SALE') {
      throw createError(
        400,
        `ไม่สามารถเปิดการขายรถคันนี้ได้ เนื่องจากสถานะรถปัจจุบันคือ "${vehicle.status}" (ต้องเป็น "พร้อมขาย / READY_FOR_SALE" และผ่าน QC แล้วเท่านั้น)`
      );
    }

    const customer = await Customer.findById(customerId);
    if (!customer) throw createError(404, 'ไม่พบข้อมูลลูกค้า');

    // Merge duplicate bundled accessories by productId to prevent duplicate-row stock bypass
    const mergedAccMap = new Map();
    for (const acc of bundledAccessories) {
      const pid = String(acc?.productId || '').trim();
      if (!pid) continue;
      const qty = Math.max(1, Number(acc.qty || 1));
      if (mergedAccMap.has(pid)) {
        const prev = mergedAccMap.get(pid);
        prev.qty += qty;
        if (acc.unitPrice !== undefined && acc.unitPrice !== '') {
          prev.unitPrice = Number(acc.unitPrice);
        }
      } else {
        mergedAccMap.set(pid, {
          productId: pid,
          qty,
          unitPrice: acc.unitPrice !== undefined && acc.unitPrice !== '' ? Number(acc.unitPrice) : undefined,
        });
      }
    }

    const builtAccessories = [];
    let bundledAccessoriesTotal = 0;

    for (const acc of mergedAccMap.values()) {
      const prod = await Product.findById(acc.productId);
      if (!prod) throw createError(404, 'ไม่พบชุดแต่ง/สินค้าที่เลือกพ่วงยอดขาย');
      if (prod.sellableQty < acc.qty) {
        throw createError(
          400,
          `สต็อกชุดแต่ง "${prod.name}" ไม่เพียงพอ (ขอใช้รวม ${acc.qty} ${prod.unit} / คงเหลือ ${prod.sellableQty} ${prod.unit})`
        );
      }
      const unitPrice = Math.max(0, Number(acc.unitPrice ?? prod.sellingPrice));
      bundledAccessoriesTotal += round2(unitPrice * acc.qty);
      builtAccessories.push({
        productId: prod._id,
        sku: prod.sku,
        name: prod.name,
        qty: acc.qty,
        unitPrice,
        unitCost: Number(prod.avgCost || 0),
      });
    }

    const finalVehiclePrice = Number(vehiclePrice ?? vehicle.sellingPrice);
    const finalDiscount = Math.max(0, Number(discountAmount || 0));
    const finalTradeIn = Math.max(0, Number(tradeInValue || 0));

    let builtFinance = {
      downPayment: 0,
      financeAmount: 0,
      flatRate: 0,
      fee: 0,
      termMonths: 0,
      monthlyPayment: 0,
      financeStatus: 'NONE',
      financeNote: '',
    };

    if (saleType === 'FINANCE') {
      if (!financeInfo.financeCompanyId) {
        throw createError(400, 'กรุณาเลือกบริษัทไฟแนนซ์ภายนอกสำหรับการขายเงินผ่อน');
      }
      const fc = await FinanceCompany.findById(financeInfo.financeCompanyId).lean();
      if (!fc) throw createError(404, 'ไม่พบข้อมูลบริษัทไฟแนนซ์');

      const termMonths = Number(financeInfo.termMonths || 36);
      const matchedRate = (fc.rateTables || []).find(
        (r) => r.condition === vehicle.condition && Number(r.termMonths) === termMonths
      );
      const flatRate =
        financeInfo.flatRate !== undefined && financeInfo.flatRate !== ''
          ? Number(financeInfo.flatRate)
          : matchedRate?.flatRateMonthly ?? 1.5;
      const fee =
        financeInfo.fee !== undefined && financeInfo.fee !== ''
          ? Number(financeInfo.fee)
          : matchedRate?.fee ?? 0;

      const calc = calculateFinance({
        vehiclePrice: finalVehiclePrice,
        bundledAccessoriesTotal,
        discountAmount: finalDiscount,
        downPayment: Number(financeInfo.downPayment || 0),
        tradeInValue: finalTradeIn,
        flatRateMonthly: flatRate,
        termMonths,
        fee,
      });

      builtFinance = {
        financeCompanyId: fc._id,
        downPayment: Number(financeInfo.downPayment || 0),
        financeAmount: calc.financeAmount,
        flatRate,
        fee,
        termMonths,
        monthlyPayment: calc.monthlyPayment,
        financeStatus: financeInfo.submitImmediately ? 'SUBMITTED' : 'NONE',
        submittedAt: financeInfo.submitImmediately ? new Date() : undefined,
        financeNote: financeInfo.financeNote || '',
      };
    }

    const settings =
      (await Setting.findOne({ key: 'SHOP_PROFILE' }).lean()) || DEFAULT_SHOP_PROFILE;
    const expDays = Number(reservationDays || settings.reservationDefaultDays || 7);

    const payments = [];
    const netCashPayable = Math.max(
      0,
      round2(finalVehiclePrice + bundledAccessoriesTotal - finalDiscount - finalTradeIn)
    );
    if (Number(initialBookingAmount) > 0) {
      payments.push({
        type:
          saleType === 'CASH' && Number(initialBookingAmount) >= netCashPayable
            ? 'CASH'
            : 'BOOKING',
        amount: Number(initialBookingAmount),
        method: initialPaymentMethod || 'TRANSFER',
        paidAt: new Date(),
        slipFileId: initialSlipFileId || '',
        referenceNo: initialPaymentRef || '',
        note: 'รับเงินจอง/ชำระพร้อมเปิดใบขาย',
      });
    }

    const docNo = await generateDocNo('STL');
    const deal = new SalesDeal({
      docNo,
      customerId: customer._id,
      vehicleId: vehicle._id,
      saleType,
      vehiclePrice: finalVehiclePrice,
      bundledAccessories: builtAccessories,
      freebies: Array.isArray(freebies) ? freebies.filter((f) => f && f.name) : [],
      discountAmount: finalDiscount,
      discountReason,
      discountApprovalStatus: finalDiscount > 0 ? 'PENDING' : 'NOT_REQUIRED',
      tradeInAppraisalId: tradeInAppraisalId || undefined,
      tradeInValue: finalTradeIn,
      financeInfo: builtFinance,
      payments,
      settlementStatus: 'PENDING',
      reservationExpiresAt: new Date(Date.now() + expDays * 86400000),
      status: 'ACTIVE',
      salesPersonId: req.user._id,
      note,
    });

    await refreshDealCostingSnapshot(deal, vehicle);
    await deal.save();

    if (deal.payments.length > 0) {
      await postDealPayment({ deal, payment: deal.payments[0], user: req.user });
    }

    // Update vehicle status
    vehicle.status =
      saleType === 'FINANCE' && builtFinance.financeStatus === 'SUBMITTED'
        ? 'FINANCE_PENDING'
        : 'RESERVED';
    await vehicle.save();

    // Auto-create Accessory Install Prep (Doc 2) if accessories are bundled so QC must approve before delivery!
    let createdAccessoryPrep = null;
    if (builtAccessories.length > 0) {
      createdAccessoryPrep = await VehiclePrep.create({
        docNo: await generateDocNo('PRP'),
        vehicleId: vehicle._id,
        salesDealId: deal._id,
        prepType: 'ACCESSORY_INSTALL',
        checklistItems: [
          ...builtAccessories.map((a) => ({
            item: `ติดตั้งชุดแต่ง: ${a.name} (${a.qty} ชิ้น)`,
            checked: false,
          })),
          { item: 'ตรวจสอบความแน่นหนาและความปลอดภัย QC ก่อนปล่อยรถ', checked: false },
        ],
        qcStatus: 'IN_PROGRESS',
        qcNote: `ติดตั้งชุดแต่งพ่วงยอดขายตามใบจอง ${deal.docNo}`,
        createdBy: req.user._id,
      });
    }

    await logAudit({
      user: req.user,
      action: 'CREATE_SALES_DEAL',
      entity: 'SalesDeal',
      entityId: deal._id,
      docNo: deal.docNo,
      after: {
        saleType,
        vehicleVin: vehicle.vin,
        bundledCount: builtAccessories.length,
        discountAmount: finalDiscount,
        financeAmount: builtFinance.financeAmount,
      },
    });

    res.status(201).json({
      success: true,
      message: `เปิดใบจอง/รายการขายเลขที่ ${deal.docNo} เรียบร้อยแล้ว${
        createdAccessoryPrep ? ` (สร้างใบติดตั้งชุดแต่ง ${createdAccessoryPrep.docNo} อัตโนมัติ)` : ''
      }`,
      data: sanitizeForRole(
        { deal: deal.toObject(), createdAccessoryPrep },
        req.user.role
      ),
    });
  } catch (err) {
    next(err);
  }
}

async function updateFinanceStatus(req, res, next) {
  try {
    const deal = await SalesDeal.findById(req.params.id);
    if (!deal) throw createError(404, 'ไม่พบรายการขาย');
    if (deal.status !== 'ACTIVE') throw createError(400, 'รายการขายนี้ไม่ได้อยู่ในสถานะกำลังดำเนินการ');
    if (deal.saleType !== 'FINANCE') throw createError(400, 'รายการขายนี้เป็นการขายเงินสด');

    const { financeStatus, financeNote, downPayment, termMonths, flatRate, fee, financeCompanyId } =
      req.body;
    const vehicle = await Vehicle.findById(deal.vehicleId);

    if (financeCompanyId) deal.financeInfo.financeCompanyId = financeCompanyId;
    if (downPayment !== undefined) deal.financeInfo.downPayment = Math.max(0, Number(downPayment));
    if (termMonths !== undefined) deal.financeInfo.termMonths = Number(termMonths);
    if (flatRate !== undefined) deal.financeInfo.flatRate = Math.max(0, Number(flatRate));
    if (fee !== undefined) deal.financeInfo.fee = Math.max(0, Number(fee));
    if (financeNote !== undefined) deal.financeInfo.financeNote = financeNote;

    // Recalculate finance amount & monthly installment if figures changed
    const bundledTotal = (deal.bundledAccessories || []).reduce(
      (s, a) => s + Number(a.qty) * Number(a.unitPrice),
      0
    );
    const calc = calculateFinance({
      vehiclePrice: deal.vehiclePrice,
      bundledAccessoriesTotal: bundledTotal,
      discountAmount: deal.discountAmount,
      downPayment: deal.financeInfo.downPayment,
      tradeInValue: deal.tradeInValue,
      flatRateMonthly: deal.financeInfo.flatRate,
      termMonths: deal.financeInfo.termMonths || 36,
      fee: deal.financeInfo.fee || 0,
    });
    deal.financeInfo.financeAmount = calc.financeAmount;
    deal.financeInfo.monthlyPayment = calc.monthlyPayment;

    if (financeStatus) {
      deal.financeInfo.financeStatus = financeStatus;
      if (financeStatus === 'SUBMITTED') {
        deal.financeInfo.submittedAt = new Date();
        if (vehicle) vehicle.status = 'FINANCE_PENDING';
      } else if (financeStatus === 'APPROVED') {
        deal.financeInfo.approvedAt = new Date();
        if (vehicle) {
          const hasBundle = (deal.bundledAccessories || []).length > 0;
          const accQcOk =
            !hasBundle ||
            Boolean(
              await VehiclePrep.exists({
                vehicleId: vehicle._id,
                salesDealId: deal._id,
                prepType: 'ACCESSORY_INSTALL',
                qcStatus: 'QC_PASSED',
              })
            );
          const discountOk =
            !(deal.discountAmount > 0) || deal.discountApprovalStatus === 'APPROVED';
          vehicle.status =
            deal.settlementStatus === 'PAYMENT_VERIFIED' && accQcOk && discountOk
              ? 'READY_FOR_DELIVERY'
              : 'FINANCE_APPROVED';
        }
      } else if (financeStatus === 'REJECTED') {
        if (vehicle) vehicle.status = 'RESERVED';
      }
    }

    await deal.save();
    if (vehicle) await vehicle.save();

    await logAudit({
      user: req.user,
      action: 'UPDATE_FINANCE_STATUS',
      entity: 'SalesDeal',
      entityId: deal._id,
      docNo: deal.docNo,
      after: { financeStatus: deal.financeInfo.financeStatus, financeNote },
    });

    res.json({
      success: true,
      message: 'อัปเดตสถานะไฟแนนซ์เรียบร้อยแล้ว',
      data: sanitizeForRole(deal.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function addDealPayment(req, res, next) {
  try {
    const deal = await SalesDeal.findById(req.params.id);
    if (!deal) throw createError(404, 'ไม่พบรายการขาย');
    if (deal.status === 'CANCELLED') throw createError(400, 'รายการขายนี้ถูกยกเลิกแล้ว');
    if (deal.status === 'COMPLETED') {
      throw createError(400, 'ไม่สามารถเพิ่มรายการรับเงินในใบขายที่ส่งมอบรถไปแล้วได้ (กรุณาบันทึกรับชำระที่เอกสาร AR ในเมนูบัญชี)');
    }

    const { type, amount, method = 'TRANSFER', paidAt, slipFileId = '', referenceNo = '', note = '', verifyNow = false } =
      req.body;
    const amt = Number(amount || 0);
    if (amt <= 0) throw createError(400, 'กรุณาระบุยอดเงินรับชำระมากกว่า 0 บาท');

    const canVerify = ['ACCOUNTING', 'MANAGEMENT'].includes(req.user.role) && Boolean(verifyNow);

    deal.payments.push({
      type,
      amount: amt,
      method,
      paidAt: paidAt ? new Date(paidAt) : new Date(),
      slipFileId,
      referenceNo,
      note,
      ...(canVerify ? { verifiedBy: req.user._id, verifiedAt: new Date() } : {}),
    });

    await deal.save();

    if (deal.status === 'ACTIVE' && deal.payments.length > 0) {
      await postDealPayment({
        deal,
        payment: deal.payments[deal.payments.length - 1],
        user: req.user,
      });
    }

    await logAudit({
      user: req.user,
      action: 'ADD_DEAL_PAYMENT',
      entity: 'SalesDeal',
      entityId: deal._id,
      docNo: deal.docNo,
      after: { type, amount: amt, method, verified: canVerify },
    });

    res.status(201).json({
      success: true,
      message: 'บันทึกรายการรับชำระเงินเรียบร้อยแล้ว',
      data: sanitizeForRole(deal.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function recheckSettlementAfterPaymentChange(deal) {
  if (deal.settlementStatus !== 'PAYMENT_VERIFIED') return false;

  const bundledTotal = (deal.bundledAccessories || []).reduce(
    (s, a) => s + Number(a.qty) * Number(a.unitPrice),
    0
  );
  const netTotal = round2(deal.vehiclePrice + bundledTotal - (deal.discountAmount || 0));
  const requiredCustomerPay =
    deal.saleType === 'CASH'
      ? Math.max(0, round2(netTotal - (deal.tradeInValue || 0)))
      : Math.max(0, Number(deal.financeInfo?.downPayment || 0));

  const totalCustomerPaid = (deal.payments || [])
    .filter((p) => p.type !== 'FINANCE_PAYOUT')
    .reduce((s, p) => s + Number(p.amount || 0), 0);

  if (totalCustomerPaid + 0.01 < requiredCustomerPay) {
    deal.settlementStatus = 'PENDING';
    deal.verifiedBy = undefined;
    deal.verifiedAt = undefined;

    const vehicle = await Vehicle.findById(deal.vehicleId);
    if (vehicle && vehicle.status === 'READY_FOR_DELIVERY') {
      vehicle.status =
        deal.saleType === 'FINANCE' && deal.financeInfo?.financeStatus === 'APPROVED'
          ? 'FINANCE_APPROVED'
          : 'RESERVED';
      await vehicle.save();
    }
    return true;
  }

  return false;
}

async function updateDealPayment(req, res, next) {
  try {
    const deal = await SalesDeal.findById(req.params.id);
    if (!deal) throw createError(404, 'ไม่พบรายการขาย');
    if (deal.status === 'CANCELLED') {
      throw createError(400, 'ไม่สามารถแก้ไขรายการรับเงินของใบขายที่ยกเลิกแล้วได้');
    }
    if (deal.status === 'COMPLETED') {
      throw createError(400, 'ไม่สามารถแก้ไขรายการรับเงินของใบขายที่ส่งมอบรถไปแล้วได้');
    }

    const canAccVerify =
      ['ACCOUNTING', 'MANAGEMENT'].includes(req.user.role) ||
      (await hasAnyMenuPermission(req.user.role, ['accounting']));

    if (deal.settlementStatus === 'PAYMENT_VERIFIED' && !canAccVerify) {
      throw createError(
        403,
        'ใบขายนี้ผ่านการยืนยันรับเงินจากฝ่ายบัญชีแล้ว เฉพาะฝ่ายบัญชีหรือฝ่ายบริหารเท่านั้นที่สามารถแก้ไขได้'
      );
    }

    const payment = deal.payments.id(req.params.paymentId);
    if (!payment) throw createError(404, 'ไม่พบรายการรับเงินที่ต้องการแก้ไข');

    const { type, amount, method, paidAt, slipFileId, referenceNo, note, verifyNow } = req.body;
    const before = {
      type: payment.type,
      amount: payment.amount,
      method: payment.method,
      referenceNo: payment.referenceNo,
      slipFileId: payment.slipFileId,
      note: payment.note,
    };

    if (amount !== undefined) {
      const amt = Number(amount);
      if (!Number.isFinite(amt) || amt <= 0) {
        throw createError(400, 'กรุณาระบุยอดเงินรับชำระมากกว่า 0 บาท');
      }
      payment.amount = amt;
    }
    if (type !== undefined) payment.type = type;
    if (method !== undefined) payment.method = method;
    if (paidAt) payment.paidAt = new Date(paidAt);
    if (referenceNo !== undefined) payment.referenceNo = String(referenceNo || '').trim();
    if (note !== undefined) payment.note = String(note || '').trim();
    if (slipFileId !== undefined) payment.slipFileId = String(slipFileId || '').trim();

    if (canAccVerify) {
      if (verifyNow || payment.verifiedBy) {
        payment.verifiedBy = req.user._id;
        payment.verifiedAt = new Date();
      }
    } else {
      payment.verifiedBy = undefined;
      payment.verifiedAt = undefined;
    }

    const revertedSettlement = await recheckSettlementAfterPaymentChange(deal);
    await deal.save();

    if (
      before.amount !== payment.amount ||
      before.method !== payment.method ||
      before.type !== payment.type
    ) {
      await voidDealPaymentEntries(deal._id, payment._id, {
        reason: `แก้ไขรายการรับเงินในใบที่ 3 (${deal.docNo})`,
        user: req.user,
      });
      if (payment.type !== 'FINANCE_PAYOUT') {
        await postDealPayment({
          deal,
          payment,
          user: req.user,
          keySuffix: String(Date.now()),
        });
      }
    }

    await logAudit({
      user: req.user,
      action: 'UPDATE_DEAL_PAYMENT',
      entity: 'SalesDeal',
      entityId: deal._id,
      docNo: deal.docNo,
      note: revertedSettlement
        ? 'แก้ไขรายการรับเงิน และปรับสถานะยืนยันรับเงินกลับเป็นรอดำเนินการเนื่องจากยอดรวมไม่ครบ'
        : 'แก้ไขรายการรับเงินในใบที่ 3',
      before,
      after: {
        type: payment.type,
        amount: payment.amount,
        method: payment.method,
        referenceNo: payment.referenceNo,
        slipFileId: payment.slipFileId,
        note: payment.note,
        revertedSettlement,
      },
    });

    res.json({
      success: true,
      message: revertedSettlement
        ? 'แก้ไขรายการรับเงินแล้ว (ยอดรวมต่ำกว่าที่ต้องชำระ ระบบปรับสถานะบัญชีกลับเป็นรอดำเนินการอัตโนมัติ)'
        : 'แก้ไขรายการรับเงินเรียบร้อยแล้ว',
      data: sanitizeForRole(deal.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function deleteDealPayment(req, res, next) {
  try {
    const deal = await SalesDeal.findById(req.params.id);
    if (!deal) throw createError(404, 'ไม่พบรายการขาย');
    if (deal.status === 'CANCELLED') {
      throw createError(400, 'ไม่สามารถลบรายการรับเงินของใบขายที่ยกเลิกแล้วได้');
    }
    if (deal.status === 'COMPLETED') {
      throw createError(400, 'ไม่สามารถลบรายการรับเงินของใบขายที่ส่งมอบรถไปแล้วได้');
    }

    const canAccVerify =
      ['ACCOUNTING', 'MANAGEMENT'].includes(req.user.role) ||
      (await hasAnyMenuPermission(req.user.role, ['accounting']));

    if (deal.settlementStatus === 'PAYMENT_VERIFIED' && !canAccVerify) {
      throw createError(
        403,
        'ใบขายนี้ผ่านการยืนยันรับเงินจากฝ่ายบัญชีแล้ว เฉพาะฝ่ายบัญชีหรือฝ่ายบริหารเท่านั้นที่สามารถลบได้'
      );
    }

    const payment = deal.payments.id(req.params.paymentId);
    if (!payment) throw createError(404, 'ไม่พบรายการรับเงินที่ต้องการลบ');

    const before = {
      type: payment.type,
      amount: payment.amount,
      method: payment.method,
      referenceNo: payment.referenceNo,
      slipFileId: payment.slipFileId,
      note: payment.note,
    };

    payment.deleteOne();

    const revertedSettlement = await recheckSettlementAfterPaymentChange(deal);
    await deal.save();

    await logAudit({
      user: req.user,
      action: 'DELETE_DEAL_PAYMENT',
      entity: 'SalesDeal',
      entityId: deal._id,
      docNo: deal.docNo,
      note: revertedSettlement
        ? 'ลบรายการรับเงิน และปรับสถานะยืนยันรับเงินกลับเป็นรอดำเนินการเนื่องจากยอดรวมไม่ครบ'
        : 'ลบรายการรับเงินในใบที่ 3',
      before,
      after: { deleted: true, revertedSettlement },
    });

    await voidDealPaymentEntries(deal._id, req.params.paymentId, {
      reason: `ลบรายการรับเงินในใบที่ 3 (${deal.docNo})`,
      user: req.user,
    });

    res.json({
      success: true,
      message: revertedSettlement
        ? 'ลบรายการรับเงินแล้ว (ยอดรวมต่ำกว่าที่ต้องชำระ ระบบปรับสถานะบัญชีกลับเป็นรอดำเนินการอัตโนมัติ)'
        : 'ลบรายการรับเงินเรียบร้อยแล้ว',
      data: sanitizeForRole(deal.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Doc 3 Accounting Verification (ACCOUNTING / MANAGEMENT)
 * Marks settlementStatus = 'PAYMENT_VERIFIED' to unlock Delivery (Hard Lock #3)
 */
async function verifySettlement(req, res, next) {
  try {
    const deal = await SalesDeal.findById(req.params.id);
    if (!deal) throw createError(404, 'ไม่พบใบสรุปต้นทุนและรับเงิน (ใบที่ 3)');
    if (deal.status !== 'ACTIVE') throw createError(400, 'รายการขายนี้ไม่ได้อยู่ในสถานะกำลังดำเนินการ');

    if (deal.discountAmount > 0 && deal.discountApprovalStatus !== 'APPROVED') {
      throw createError(
        400,
        'ไม่สามารถยืนยันรับเงินได้ เนื่องจากส่วนลดพิเศษของรายการนี้ยังไม่ได้รับการอนุมัติจากฝ่ายบริหาร'
      );
    }

    const bundledTotal = (deal.bundledAccessories || []).reduce(
      (s, a) => s + Number(a.qty) * Number(a.unitPrice),
      0
    );
    const netTotal = round2(deal.vehiclePrice + bundledTotal - deal.discountAmount);
    const requiredCustomerPay =
      deal.saleType === 'CASH'
        ? Math.max(0, round2(netTotal - deal.tradeInValue))
        : Math.max(0, Number(deal.financeInfo?.downPayment || 0));

    const totalCustomerPaid = (deal.payments || [])
      .filter((p) => p.type !== 'FINANCE_PAYOUT')
      .reduce((s, p) => s + Number(p.amount || 0), 0);

    if (totalCustomerPaid + 0.01 < requiredCustomerPay) {
      throw createError(
        400,
        `ยอดรับเงินจากลูกค้ายังไม่ครบ (รับแล้ว ${totalCustomerPaid.toLocaleString()} บาท / ต้องชำระ ${requiredCustomerPay.toLocaleString()} บาท)`
      );
    }

    // Mark all payments verified
    const now = new Date();
    for (const p of deal.payments) {
      if (!p.verifiedBy) {
        p.verifiedBy = req.user._id;
        p.verifiedAt = now;
      }
    }

    await refreshDealCostingSnapshot(deal);
    deal.settlementStatus = 'PAYMENT_VERIFIED';
    deal.verifiedBy = req.user._id;
    deal.verifiedAt = now;
    await deal.save();

    // Update vehicle status if finance (or cash) AND accessory QC are also ready
    const vehicle = await Vehicle.findById(deal.vehicleId);
    if (vehicle && vehicle.status !== 'DELIVERED') {
      const financeOk =
        deal.saleType === 'CASH' || deal.financeInfo?.financeStatus === 'APPROVED';
      const hasBundle = (deal.bundledAccessories || []).length > 0;
      const accQcOk =
        !hasBundle ||
        Boolean(
          await VehiclePrep.exists({
            vehicleId: vehicle._id,
            salesDealId: deal._id,
            prepType: 'ACCESSORY_INSTALL',
            qcStatus: 'QC_PASSED',
          })
        );
      if (financeOk && accQcOk) {
        vehicle.status = 'READY_FOR_DELIVERY';
        await vehicle.save();
      }
    }

    await logAudit({
      user: req.user,
      action: 'VERIFY_DEAL_SETTLEMENT',
      entity: 'SalesDeal',
      entityId: deal._id,
      docNo: deal.docNo,
      after: {
        settlementStatus: 'PAYMENT_VERIFIED',
        totalCustomerPaid,
        netProfit: deal.costingSnapshot?.netProfit,
      },
    });

    res.json({
      success: true,
      message: `ยืนยันรับเงินและตรวจต้นทุนใบที่ 3 (${deal.docNo}) เรียบร้อยแล้ว`,
      data: sanitizeForRole(deal.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function cancelDeal(req, res, next) {
  try {
    const deal = await SalesDeal.findById(req.params.id);
    if (!deal) throw createError(404, 'ไม่พบรายการขาย');
    if (deal.status === 'COMPLETED') {
      throw createError(400, 'ไม่สามารถยกเลิกรายการที่ส่งมอบรถไปแล้วได้');
    }

    deal.status = 'CANCELLED';
    deal.note = `${deal.note ? deal.note + ' | ' : ''}ยกเลิก: ${req.body.reason || 'ไม่ระบุเหตุผล'}`;
    await deal.save();

    const vehicle = await Vehicle.findById(deal.vehicleId);
    if (vehicle && vehicle.status !== 'DELIVERED') {
      vehicle.status = 'READY_FOR_SALE';
      await vehicle.save();
    }

    // Clean up any unstarted/open accessory prep created exclusively for this cancelled deal
    await VehiclePrep.deleteMany({
      salesDealId: deal._id,
      prepType: 'ACCESSORY_INSTALL',
      qcStatus: { $ne: 'QC_PASSED' },
      'issuedParts.0': { $exists: false },
    });

    await logAudit({
      user: req.user,
      action: 'CANCEL_SALES_DEAL',
      entity: 'SalesDeal',
      entityId: deal._id,
      docNo: deal.docNo,
      note: req.body.reason || '',
    });

    res.json({
      success: true,
      message: `ยกเลิกใบจอง ${deal.docNo} และคืนสถานะรถเป็น "พร้อมขาย" เรียบร้อยแล้ว`,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Counter POS Retail Sales (Accessories / Parts / Car Care)
 * Deducts sellableQty, logs StockMovement (POS_OUT), creates PAID TAX_INV_RECEIPT
 */
async function createPosSale(req, res, next) {
  try {
    const {
      customerId,
      partyName = 'ลูกค้าทั่วไป (หน้าร้าน)',
      partyTaxId = '',
      partyAddress = '',
      partyPhone = '',
      items = [],
      paymentMethod = 'CASH',
      vatMode = 'INCLUSIVE',
      note = '',
    } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      throw createError(400, 'กรุณาเพิ่มสินค้าในตะกร้าอย่างน้อย 1 รายการ');
    }

    let customer = null;
    if (customerId) {
      customer = await Customer.findById(customerId).lean();
    }

    // Aggregate quantities per productId before validating stock
    const posQtyByProd = new Map();
    for (const item of items) {
      const pid = String(item.productId || '');
      posQtyByProd.set(pid, (posQtyByProd.get(pid) || 0) + Math.max(1, Number(item.qty || 1)));
    }

    // Validate stock first using cached Product instances (prevents duplicate-SKU lost updates)
    const productCache = new Map();
    const resolvedItems = [];
    let rawTotal = 0;
    for (const item of items) {
      const pid = String(item.productId || '');
      let product = productCache.get(pid);
      if (!product) {
        product = await Product.findById(item.productId);
        if (!product) throw createError(404, 'ไม่พบสินค้าในคลัง');
        productCache.set(pid, product);
      }
      const qty = Math.max(1, Number(item.qty || 1));
      const totalReq = posQtyByProd.get(String(product._id)) || qty;
      if (product.sellableQty < totalReq) {
        throw createError(
          400,
          `สินค้า "${product.name}" คงเหลือไม่พอขาย (ต้องการรวม ${totalReq} / เหลือ ${product.sellableQty} ${product.unit})`
        );
      }
      const unitPrice = Number(item.unitPrice ?? product.sellingPrice);
      const amount = round2(unitPrice * qty);
      rawTotal = round2(rawTotal + amount);
      resolvedItems.push({ product, qty, unitPrice, amount });
    }

    const docNo = await generateDocNo('INV');
    const vat = calculateVAT({ amount: rawTotal, vatMode });

    const accDoc = await AccountingDoc.create({
      docNo,
      docType: 'TAX_INV_RECEIPT',
      refType: 'POS',
      partyName: customer?.fullName || partyName,
      partyTaxId: customer?.idCardOrTaxId || partyTaxId,
      partyAddress: customer?.address || partyAddress,
      partyPhone: customer?.phone || partyPhone,
      items: resolvedItems.map((r) => ({
        description: `${r.product.sku} - ${r.product.name}`,
        qty: r.qty,
        unitPrice: r.unitPrice,
        amount: r.amount,
      })),
      vatMode,
      subtotal: vat.subtotal,
      vatAmount: vat.vatAmount,
      grandTotal: vat.grandTotal,
      paidAmount: vat.grandTotal,
      paymentMethod,
      payments: [
        {
          amount: vat.grandTotal,
          method: paymentMethod,
          paidAt: new Date(),
          note: 'ชำระเงินสด/โอนหน้าร้าน POS',
          recordedBy: req.user._id,
        },
      ],
      status: 'PAID',
      issueDate: new Date(),
      note: note || 'ขายสินค้าหน้าร้าน (POS)',
      issuedBy: req.user._id,
    });

    // Deduct stock on cached Product instances & save each unique product once
    let posTotalCost = 0;
    for (const r of resolvedItems) {
      r.product.sellableQty -= r.qty;
      const unitCost = Number(r.product.avgCost || 0);
      posTotalCost = round2(posTotalCost + r.qty * unitCost);

      await StockMovement.create({
        docNo,
        productId: r.product._id,
        type: 'POS_OUT',
        bucket: 'SELLABLE',
        qtyChange: -r.qty,
        unitCost,
        refDocType: 'AccountingDoc',
        refDocId: accDoc._id,
        refDocNo: docNo,
        performedBy: req.user._id,
        note: `ขายหน้าร้าน POS เลขที่ ${docNo}`,
        approvalStatus: 'APPROVED',
      });
    }
    for (const prod of productCache.values()) {
      await prod.save();
    }

    await postPosSale({ accDoc, totalCost: posTotalCost, user: req.user });

    await logAudit({
      user: req.user,
      action: 'POS_SALE',
      entity: 'AccountingDoc',
      entityId: accDoc._id,
      docNo,
      after: { itemCount: resolvedItems.length, grandTotal: accDoc.grandTotal, paymentMethod },
    });

    res.status(201).json({
      success: true,
      message: `บันทึกการขายหน้าร้านและออกใบเสร็จเลขที่ ${docNo} เรียบร้อยแล้ว`,
      data: sanitizeForRole(accDoc.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listDeals,
  getDeal,
  calculateFinancePreview,
  createDeal,
  updateFinanceStatus,
  addDealPayment,
  updateDealPayment,
  deleteDealPayment,
  verifySettlement,
  cancelDeal,
  createPosSale,
};
