const ServiceJob = require('../models/ServiceJob');
const PartRequisition = require('../models/PartRequisition');
const Customer = require('../models/Customer');
const Product = require('../models/Product');
const StockMovement = require('../models/StockMovement');
const AccountingDoc = require('../models/AccountingDoc');
const { generateDocNo } = require('../utils/counter');
const { sanitizeForRole } = require('../utils/sanitize');
const { calculateVAT, round2 } = require('../utils/finance');
const { logAudit } = require('../utils/audit');
const { postJobDirectPartIssue, postServiceJobBill } = require('../services/ledgerService');
const { createError } = require('../middlewares/errorHandler');

function normalizeLaborItems(rawItems = []) {
  if (!Array.isArray(rawItems)) return [];
  return rawItems
    .filter((l) => l && String(l.description || '').trim())
    .map((l) => {
      const qty = Math.max(1, Number(l.qty || 1));
      const hasUnitPrice = l.unitPrice !== undefined && l.unitPrice !== null && l.unitPrice !== '';
      const unitPrice = hasUnitPrice
        ? Math.max(0, Number(l.unitPrice || 0))
        : Math.max(0, round2(Number(l.amount || 0) / qty));
      const amount = hasUnitPrice
        ? round2(qty * unitPrice)
        : Math.max(0, round2(Number(l.amount || 0)));
      return {
        serviceCatalogId: l.serviceCatalogId || null,
        code: String(l.code || '').trim(),
        category: String(l.category || '').trim(),
        description: String(l.description).trim(),
        qty,
        unitPrice,
        amount,
      };
    });
}

async function listJobs(req, res, next) {
  try {
    const {
      jobType,
      status,
      statusGroup,
      claimCategory,
      assignedMechanicId,
      customerId,
      search,
      page = 1,
      limit = 30,
    } = req.query;
    const filter = {};
    if (jobType) filter.jobType = jobType;
    if (status) {
      filter.status = status;
    } else if (statusGroup === 'ACTIVE') {
      filter.status = { $in: ['OPEN', 'IN_PROGRESS', 'WAIT_CLAIM_APPROVAL'] };
    }
    if (claimCategory) filter.claimCategory = claimCategory;
    if (assignedMechanicId) filter.assignedMechanicId = assignedMechanicId;
    if (customerId) filter.customerId = customerId;
    if (search && String(search).trim()) {
      const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(escaped, 'i');
      const custIds = await Customer.find({ $or: [{ fullName: rx }, { phone: rx }, { idCardOrTaxId: rx }] })
        .select('_id')
        .lean();
      filter.$or = [
        { jobNo: rx },
        { 'vehicleInfo.licensePlate': rx },
        { 'vehicleInfo.vin': rx },
        { 'vehicleInfo.model': rx },
        { customerId: { $in: custIds.map((c) => c._id) } },
      ];
    }

    const skip = (Number(page) - 1) * Number(limit);
    const [items, total, statusAgg, myActiveCount] = await Promise.all([
      ServiceJob.find(filter)
        .populate('customerId', 'fullName phone idCardOrTaxId')
        .populate('assignedMechanicId', 'fullName role')
        .populate('qcBy', 'fullName')
        .populate('createdBy', 'fullName')
        .populate('billedDocId', 'docNo docType status')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .lean(),
      ServiceJob.countDocuments(filter),
      ServiceJob.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
      ServiceJob.countDocuments({
        assignedMechanicId: req.user._id,
        status: { $nin: ['COMPLETED', 'CANCELLED'] },
      }),
    ]);

    const statusCounts = {};
    let totalAll = 0;
    for (const row of statusAgg) {
      statusCounts[row._id] = row.count;
      totalAll += row.count;
    }
    const summary = {
      total: totalAll,
      active:
        (statusCounts.OPEN || 0) +
        (statusCounts.IN_PROGRESS || 0) +
        (statusCounts.WAIT_CLAIM_APPROVAL || 0),
      waitParts: statusCounts.WAIT_PARTS || 0,
      qcPassed: statusCounts.QC_PASSED || 0,
      completed: statusCounts.COMPLETED || 0,
      myActive: myActiveCount || 0,
    };

    // Attach pending/issued requisition counts for each job
    const jobIds = items.map((j) => j._id);
    const reqDocs = jobIds.length
      ? await PartRequisition.find({ serviceJobId: { $in: jobIds } })
          .select('serviceJobId status reqNo')
          .lean()
      : [];
    const reqMap = new Map();
    for (const r of reqDocs) {
      const k = String(r.serviceJobId);
      if (!reqMap.has(k)) reqMap.set(k, { pending: 0, issued: 0, total: 0 });
      const entry = reqMap.get(k);
      entry.total += 1;
      if (r.status === 'PENDING') entry.pending += 1;
      else if (r.status === 'ISSUED') entry.issued += 1;
    }

    const enriched = items.map((j) => ({
      ...j,
      requisitionSummary: reqMap.get(String(j._id)) || { pending: 0, issued: 0, total: 0 },
    }));

    res.json({
      success: true,
      data: sanitizeForRole(enriched, req.user.role),
      total,
      page: Number(page),
      limit: Number(limit),
      summary,
    });
  } catch (err) {
    next(err);
  }
}

async function getJob(req, res, next) {
  try {
    const job = await ServiceJob.findById(req.params.id)
      .populate('customerId')
      .populate('assignedMechanicId', 'fullName role')
      .populate('issuedParts.productId', 'sku name unit')
      .populate('issuedParts.issuedBy', 'fullName')
      .populate('qcBy', 'fullName')
      .populate('createdBy', 'fullName')
      .populate('billedDocId', 'docNo docType status grandTotal')
      .lean();
    if (!job) throw createError(404, 'ไม่พบใบงานศูนย์บริการ');

    const requisitions = await PartRequisition.find({ serviceJobId: job._id })
      .populate('requestedBy', 'fullName role')
      .populate('issuedBy', 'fullName role')
      .populate('rejectedBy', 'fullName role')
      .sort({ createdAt: -1 })
      .lean();

    res.json({
      success: true,
      data: sanitizeForRole({ ...job, requisitions }, req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function createJob(req, res, next) {
  try {
    const {
      jobType,
      claimCategory = 'NONE',
      claimReferenceNo = '',
      customerId,
      assignedMechanicId = null,
      vehicleInfo,
      symptomOrRequest,
      mechanicNote = '',
      laborItems = [],
      discountAmount = 0,
      beforePhotos = [],
    } = req.body;

    const customer = await Customer.findById(customerId);
    if (!customer) throw createError(404, 'ไม่พบข้อมูลลูกค้า');

    const resolvedMechanicId =
      assignedMechanicId || (req.user.role === 'MECHANIC' ? req.user._id : null);

    const jobNo = await generateDocNo('JOB');
    const job = await ServiceJob.create({
      jobNo,
      jobType,
      claimCategory: jobType === 'CLAIM' ? claimCategory || 'OEM_HONDA_YAMAHA' : 'NONE',
      claimReferenceNo,
      customerId: customer._id,
      assignedMechanicId: resolvedMechanicId || null,
      vehicleInfo,
      symptomOrRequest,
      mechanicNote,
      laborItems: normalizeLaborItems(laborItems),
      discountAmount: Math.max(0, Number(discountAmount || 0)),
      beforePhotos: Array.isArray(beforePhotos) ? beforePhotos : [],
      status: jobType === 'CLAIM' ? 'WAIT_CLAIM_APPROVAL' : 'OPEN',
      createdBy: req.user._id,
    });

    await logAudit({
      user: req.user,
      action: 'CREATE_SERVICE_JOB',
      entity: 'ServiceJob',
      entityId: job._id,
      docNo: job.jobNo,
      after: {
        jobType,
        claimCategory: job.claimCategory,
        assignedMechanicId: job.assignedMechanicId,
        vehicleInfo: job.vehicleInfo,
        totalAmount: job.totalAmount,
      },
    });

    res.status(201).json({
      success: true,
      message: `เปิดใบงานช่างเลขที่ ${job.jobNo} เรียบร้อยแล้ว`,
      data: sanitizeForRole(job.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function updateJob(req, res, next) {
  try {
    const job = await ServiceJob.findById(req.params.id);
    if (!job) throw createError(404, 'ไม่พบใบงานศูนย์บริการ');
    if (job.status === 'COMPLETED' || job.status === 'CANCELLED') {
      throw createError(400, 'ใบงานนี้ปิดงานหรือยกเลิกแล้ว ไม่สามารถแก้ไขได้');
    }

    const {
      status,
      claimCategory,
      claimReferenceNo,
      assignedMechanicId,
      symptomOrRequest,
      mechanicNote,
      laborItems,
      discountAmount,
      beforePhotos,
      afterPhotos,
      vehicleInfo,
    } = req.body;

    if (status && ['OPEN', 'IN_PROGRESS', 'WAIT_PARTS', 'WAIT_CLAIM_APPROVAL', 'CANCELLED'].includes(status)) {
      job.status = status;
    }
    if (claimCategory !== undefined) job.claimCategory = claimCategory;
    if (claimReferenceNo !== undefined) job.claimReferenceNo = claimReferenceNo;
    if (assignedMechanicId !== undefined) job.assignedMechanicId = assignedMechanicId || null;
    if (symptomOrRequest !== undefined) job.symptomOrRequest = symptomOrRequest;
    if (mechanicNote !== undefined) job.mechanicNote = mechanicNote;
    if (Array.isArray(laborItems)) job.laborItems = normalizeLaborItems(laborItems);
    if (discountAmount !== undefined) job.discountAmount = Math.max(0, Number(discountAmount || 0));
    if (Array.isArray(beforePhotos)) job.beforePhotos = beforePhotos;
    if (Array.isArray(afterPhotos)) job.afterPhotos = afterPhotos;
    if (vehicleInfo) job.vehicleInfo = { ...job.vehicleInfo.toObject(), ...vehicleInfo };

    await job.save();

    res.json({
      success: true,
      message: 'อัปเดตข้อมูลใบงานช่างเรียบร้อยแล้ว',
      data: sanitizeForRole(job.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function issuePartToJob(req, res, next) {
  try {
    // Hard Rule: Mechanics cannot directly deduct stock; they MUST submit a Part Requisition for Inventory to issue
    if (!['MANAGEMENT', 'INVENTORY'].includes(req.user.role)) {
      throw createError(
        403,
        'ฝ่ายช่างไม่สามารถตัดสต็อกอะไหล่เองได้ กรุณาออก "ใบเบิกอะไหล่" เพื่อให้ฝ่ายสต็อกตรวจสอบและจ่ายอะไหล่'
      );
    }
    const { productId, qty, unitPrice } = req.body;
    const issueQty = Number(qty || 0);
    if (!productId || issueQty <= 0) {
      throw createError(400, 'กรุณาเลือกอะไหล่และระบุจำนวนเบิกมากกว่า 0');
    }

    const job = await ServiceJob.findById(req.params.id);
    if (!job) throw createError(404, 'ไม่พบใบงานศูนย์บริการ');
    if (['COMPLETED', 'CANCELLED'].includes(job.status)) {
      throw createError(400, 'ไม่สามารถเบิกอะไหล่เข้าใบงานที่ปิดแล้วได้');
    }

    const product = await Product.findById(productId);
    if (!product) throw createError(404, 'ไม่พบอะไหล่ในคลัง');
    if (product.sellableQty < issueQty) {
      throw createError(
        400,
        `อะไหล่ "${product.name}" คงเหลือไม่พอเบิก (เหลือ ${product.sellableQty} ${product.unit})`
      );
    }

    product.sellableQty -= issueQty;
    await product.save();

    const price = Number(unitPrice ?? product.sellingPrice);
    job.issuedParts.push({
      productId: product._id,
      sku: product.sku,
      name: product.name,
      qty: issueQty,
      unitPrice: price,
      unitCost: Number(product.avgCost || 0),
      totalPrice: round2(price * issueQty),
      issuedBy: req.user._id,
      issuedAt: new Date(),
    });
    if (job.status === 'OPEN' || job.status === 'WAIT_PARTS') {
      job.status = 'IN_PROGRESS';
    }
    await job.save();

    await StockMovement.create({
      docNo: job.jobNo,
      productId: product._id,
      type: 'SERVICE_JOB_OUT',
      bucket: 'SELLABLE',
      qtyChange: -issueQty,
      unitCost: Number(product.avgCost || 0),
      refDocType: 'ServiceJob',
      refDocId: job._id,
      refDocNo: job.jobNo,
      performedBy: req.user._id,
      note: `เบิกอะไหล่เข้าใบงาน ${job.jobNo}`,
      approvalStatus: 'APPROVED',
    });

    await logAudit({
      user: req.user,
      action: 'ISSUE_PART_TO_JOB',
      entity: 'ServiceJob',
      entityId: job._id,
      docNo: job.jobNo,
      after: { sku: product.sku, qty: issueQty },
    });

    const pushedPart = job.issuedParts[job.issuedParts.length - 1];
    if (pushedPart) {
      await postJobDirectPartIssue({ job, part: pushedPart, user: req.user });
    }

    res.json({
      success: true,
      message: `เบิกอะไหล่ ${product.name} จำนวน ${issueQty} ${product.unit} เข้าใบงานเรียบร้อยแล้ว`,
      data: sanitizeForRole(job.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function qcServiceJob(req, res, next) {
  try {
    if (!['MANAGEMENT', 'INSPECTION'].includes(req.user.role)) {
      throw createError(403, 'เฉพาะฝ่ายตรวจสอบรถ (QC) หรือฝ่ายบริหารเท่านั้นที่สามารถบันทึกผลตรวจ QC ใบงานได้');
    }
    const { passed = true, qcNote = '' } = req.body;
    const job = await ServiceJob.findById(req.params.id);
    if (!job) throw createError(404, 'ไม่พบใบงานศูนย์บริการ');
    if (['COMPLETED', 'CANCELLED'].includes(job.status)) {
      throw createError(400, 'ใบงานนี้ปิดงานหรือยกเลิกแล้ว');
    }
    if (passed) {
      const pendingReqs = await PartRequisition.countDocuments({
        serviceJobId: job._id,
        status: 'PENDING',
      });
      if (pendingReqs > 0) {
        throw createError(
          400,
          `ยังมีใบเบิกอะไหล่ค้างรอฝ่ายสต็อกจ่ายจำนวน ${pendingReqs} ใบ กรุณาให้ฝ่ายสต็อกจ่ายหรือยกเลิกใบเบิกก่อนกดผ่าน QC`
        );
      }
    }

    job.status = passed ? 'QC_PASSED' : 'IN_PROGRESS';
    job.qcBy = req.user._id;
    job.qcAt = new Date();
    job.qcNote = qcNote;
    await job.save();

    await logAudit({
      user: req.user,
      action: passed ? 'JOB_QC_PASSED' : 'JOB_QC_RETURNED',
      entity: 'ServiceJob',
      entityId: job._id,
      docNo: job.jobNo,
      after: { status: job.status, qcNote },
    });

    res.json({
      success: true,
      message: passed
        ? `ตรวจ QC ใบงาน ${job.jobNo} ผ่านเรียบร้อย (พร้อมออกบิลปิดงาน)`
        : `ส่งกลับใบงาน ${job.jobNo} เพื่อแก้ไขเพิ่มเติม`,
      data: sanitizeForRole(job.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function billServiceJob(req, res, next) {
  try {
    if (!['MANAGEMENT', 'ACCOUNTING', 'SALES'].includes(req.user.role)) {
      throw createError(403, 'เฉพาะฝ่ายบัญชี ฝ่ายขาย หรือฝ่ายบริหารเท่านั้นที่สามารถออกบิลปิดใบงานได้');
    }
    const {
      billAs = 'TAX_INV_RECEIPT', // or 'AR_CLAIM'
      vatMode = 'INCLUSIVE',
      paymentMethod = 'CASH',
      claimPayerName = '',
      note = '',
    } = req.body;

    const job = await ServiceJob.findById(req.params.id).populate('customerId');
    if (!job) throw createError(404, 'ไม่พบใบงานศูนย์บริการ');
    if (job.billedDocId) {
      throw createError(400, 'ใบงานนี้ออกเอกสารการเงินไปแล้ว');
    }
    if (job.status !== 'QC_PASSED') {
      throw createError(400, 'กรุณาให้ฝ่ายตรวจสอบรถกดผ่าน QC (QC_PASSED) ก่อนออกบิลปิดใบงาน');
    }

    const items = [
      ...(job.issuedParts || []).map((p) => ({
        description: `[อะไหล่] ${p.sku ? p.sku + ' - ' : ''}${p.name}`,
        qty: p.qty,
        unitPrice: p.unitPrice,
        amount: round2(p.qty * p.unitPrice),
      })),
      ...(job.laborItems || []).map((l) => {
        const qty = Math.max(1, Number(l.qty || 1));
        const unitPrice =
          l.unitPrice !== undefined && Number(l.unitPrice) > 0
            ? Number(l.unitPrice)
            : round2(Number(l.amount || 0) / qty);
        return {
          description: `[ค่าบริการ] ${l.code ? l.code + ' - ' : ''}${l.description}`,
          qty,
          unitPrice,
          amount: round2(l.amount),
        };
      }),
    ];

    const grossTotal = round2(items.reduce((s, i) => s + Number(i.amount || 0), 0));
    const discountAmt = Math.max(0, round2(job.discountAmount || 0));
    if (discountAmt > 0) {
      items.push({
        description: `หัก ส่วนลดค่าบริการศูนย์บริการ (ส่วนลด ${discountAmt.toLocaleString('th-TH', {
          minimumFractionDigits: 2,
        })} บาท — หักในยอดสุทธิแล้ว)`,
        qty: 1,
        unitPrice: 0,
        amount: 0,
      });
    }

    const rawTotal = Math.max(0, round2(grossTotal - discountAmt));
    const isClaimAr = billAs === 'AR_CLAIM';
    if (isClaimAr && !['MANAGEMENT', 'ACCOUNTING'].includes(req.user.role)) {
      throw createError(403, 'เฉพาะฝ่ายบัญชีหรือฝ่ายบริหารเท่านั้นที่ออกเอกสารตั้งลูกหนี้งานเคลม (AR_CLAIM) ได้');
    }
    const docType = isClaimAr ? 'AR_CLAIM' : 'TAX_INV_RECEIPT';
    const prefix = isClaimAr ? 'ARC' : 'INV';
    const docNo = await generateDocNo(prefix);
    const vat = calculateVAT({ amount: rawTotal, vatMode: isClaimAr ? 'NO_VAT' : vatMode });

    const accDoc = await AccountingDoc.create({
      docNo,
      docType,
      refType: 'ServiceJob',
      refId: job._id,
      refDocNo: job.jobNo,
      partyName: isClaimAr
        ? claimPayerName || `ลูกหนี้เคลม (${job.claimCategory}) - ${job.customerId?.fullName}`
        : job.customerId?.fullName || 'ลูกค้าศูนย์บริการ',
      partyTaxId: isClaimAr ? '' : job.customerId?.idCardOrTaxId || '',
      partyAddress: isClaimAr ? '' : job.customerId?.address || '',
      partyPhone: job.customerId?.phone || '',
      items: items.length
        ? items
        : [{ description: `บริการตามใบงาน ${job.jobNo} (${job.symptomOrRequest})`, qty: 1, unitPrice: 0, amount: 0 }],
      vatMode: isClaimAr ? 'NO_VAT' : vatMode,
      subtotal: vat.subtotal,
      vatAmount: vat.vatAmount,
      grandTotal: vat.grandTotal,
      paidAmount: isClaimAr ? 0 : vat.grandTotal,
      paymentMethod: isClaimAr ? '' : paymentMethod,
      payments: isClaimAr
        ? []
        : [
            {
              amount: vat.grandTotal,
              method: paymentMethod,
              paidAt: new Date(),
              note: `รับชำระค่าบริการใบงาน ${job.jobNo}`,
              recordedBy: req.user._id,
            },
          ],
      status: isClaimAr ? 'UNPAID' : 'PAID',
      issueDate: new Date(),
      dueDate: isClaimAr ? new Date(Date.now() + 30 * 86400000) : undefined,
      note: note || `ออกเอกสารจากใบงานศูนย์บริการ ${job.jobNo}`,
      issuedBy: req.user._id,
    });

    job.billedDocId = accDoc._id;
    job.status = 'COMPLETED';
    await job.save();

    await logAudit({
      user: req.user,
      action: 'BILL_SERVICE_JOB',
      entity: 'ServiceJob',
      entityId: job._id,
      docNo: job.jobNo,
      after: { accountingDocNo: accDoc.docNo, docType, grandTotal: accDoc.grandTotal },
    });

    // Posts revenue & VAT only (parts COGS 5102/1302 already posted at physical issue)
    await postServiceJobBill({ job, accDoc, user: req.user });

    res.json({
      success: true,
      message: `ปิดใบงาน ${job.jobNo} และสร้างเอกสารการเงินเลขที่ ${accDoc.docNo} เรียบร้อยแล้ว`,
      data: sanitizeForRole(
        { job: job.toObject(), accountingDoc: accDoc.toObject() },
        req.user.role
      ),
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listJobs,
  getJob,
  createJob,
  updateJob,
  issuePartToJob,
  qcServiceJob,
  billServiceJob,
};
