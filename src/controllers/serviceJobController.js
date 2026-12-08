const ServiceJob = require('../models/ServiceJob');
const Customer = require('../models/Customer');
const Product = require('../models/Product');
const StockMovement = require('../models/StockMovement');
const AccountingDoc = require('../models/AccountingDoc');
const { generateDocNo } = require('../utils/counter');
const { sanitizeForRole } = require('../utils/sanitize');
const { calculateVAT, round2 } = require('../utils/finance');
const { logAudit } = require('../utils/audit');
const { createError } = require('../middlewares/errorHandler');

async function listJobs(req, res, next) {
  try {
    const { jobType, status, claimCategory, search, page = 1, limit = 30 } = req.query;
    const filter = {};
    if (jobType) filter.jobType = jobType;
    if (status) filter.status = status;
    if (claimCategory) filter.claimCategory = claimCategory;
    if (search) {
      const rx = new RegExp(String(search).trim(), 'i');
      const custIds = await Customer.find({ $or: [{ fullName: rx }, { phone: rx }] })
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
    const [items, total] = await Promise.all([
      ServiceJob.find(filter)
        .populate('customerId', 'fullName phone')
        .populate('qcBy', 'fullName')
        .populate('createdBy', 'fullName')
        .populate('billedDocId', 'docNo docType status')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .lean(),
      ServiceJob.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: sanitizeForRole(items, req.user.role),
      total,
      page: Number(page),
      limit: Number(limit),
    });
  } catch (err) {
    next(err);
  }
}

async function getJob(req, res, next) {
  try {
    const job = await ServiceJob.findById(req.params.id)
      .populate('customerId')
      .populate('issuedParts.productId', 'sku name unit')
      .populate('issuedParts.issuedBy', 'fullName')
      .populate('qcBy', 'fullName')
      .populate('createdBy', 'fullName')
      .populate('billedDocId', 'docNo docType status grandTotal')
      .lean();
    if (!job) throw createError(404, 'ไม่พบใบงานศูนย์บริการ');

    res.json({
      success: true,
      data: sanitizeForRole(job, req.user.role),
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
      vehicleInfo,
      symptomOrRequest,
      mechanicNote = '',
      laborItems = [],
      beforePhotos = [],
    } = req.body;

    const customer = await Customer.findById(customerId);
    if (!customer) throw createError(404, 'ไม่พบข้อมูลลูกค้า');

    const jobNo = await generateDocNo('JOB');
    const job = await ServiceJob.create({
      jobNo,
      jobType,
      claimCategory: jobType === 'CLAIM' ? claimCategory || 'OEM_HONDA_YAMAHA' : 'NONE',
      claimReferenceNo,
      customerId: customer._id,
      vehicleInfo,
      symptomOrRequest,
      mechanicNote,
      laborItems: Array.isArray(laborItems) ? laborItems : [],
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
      after: { jobType, claimCategory: job.claimCategory, vehicleInfo: job.vehicleInfo },
    });

    res.status(201).json({
      success: true,
      message: `เปิดใบงานศูนย์บริการเลขที่ ${job.jobNo} เรียบร้อยแล้ว`,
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
      symptomOrRequest,
      mechanicNote,
      laborItems,
      beforePhotos,
      afterPhotos,
      vehicleInfo,
    } = req.body;

    if (status && ['OPEN', 'IN_PROGRESS', 'WAIT_PARTS', 'WAIT_CLAIM_APPROVAL', 'CANCELLED'].includes(status)) {
      job.status = status;
    }
    if (claimCategory !== undefined) job.claimCategory = claimCategory;
    if (claimReferenceNo !== undefined) job.claimReferenceNo = claimReferenceNo;
    if (symptomOrRequest !== undefined) job.symptomOrRequest = symptomOrRequest;
    if (mechanicNote !== undefined) job.mechanicNote = mechanicNote;
    if (Array.isArray(laborItems)) job.laborItems = laborItems;
    if (Array.isArray(beforePhotos)) job.beforePhotos = beforePhotos;
    if (Array.isArray(afterPhotos)) job.afterPhotos = afterPhotos;
    if (vehicleInfo) job.vehicleInfo = { ...job.vehicleInfo.toObject(), ...vehicleInfo };

    await job.save();

    res.json({
      success: true,
      message: 'อัปเดตข้อมูลใบงานเรียบร้อยแล้ว',
      data: sanitizeForRole(job.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function issuePartToJob(req, res, next) {
  try {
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
    const { passed = true, qcNote = '' } = req.body;
    const job = await ServiceJob.findById(req.params.id);
    if (!job) throw createError(404, 'ไม่พบใบงานศูนย์บริการ');
    if (['COMPLETED', 'CANCELLED'].includes(job.status)) {
      throw createError(400, 'ใบงานนี้ปิดงานหรือยกเลิกแล้ว');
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
      ...(job.laborItems || []).map((l) => ({
        description: `[ค่าบริการ] ${l.description}`,
        qty: 1,
        unitPrice: l.amount,
        amount: round2(l.amount),
      })),
    ];

    const rawTotal = items.reduce((s, i) => s + i.amount, 0);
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
