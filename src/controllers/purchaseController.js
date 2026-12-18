const PurchaseAppraisal = require('../models/PurchaseAppraisal');
const Vehicle = require('../models/Vehicle');
const VehiclePrep = require('../models/VehiclePrep');
const Product = require('../models/Product');
const BikeModel = require('../models/BikeModel');
const Supplier = require('../models/Supplier');
const StockMovement = require('../models/StockMovement');
const AccountingDoc = require('../models/AccountingDoc');
const { DOC_PREFIXES } = require('../config/constants');
const { generateDocNo } = require('../utils/counter');
const { sanitizeForRole, isCostRestricted } = require('../utils/sanitize');
const { calculateVAT, round2 } = require('../utils/finance');
const { logAudit } = require('../utils/audit');
const { postPurchaseReceive, allocateProportionally } = require('../services/ledgerService');
const { createError } = require('../middlewares/errorHandler');

function deepStripPurchaseTotals(obj) {
  if (obj === null || obj === undefined || obj instanceof Date) return obj;
  if (Array.isArray(obj)) return obj.map((item) => deepStripPurchaseTotals(item));
  if (typeof obj === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'totalAmount') continue;
      out[k] = deepStripPurchaseTotals(v);
    }
    return out;
  }
  return obj;
}

function maskPurchaseForRole(doc, role) {
  const sanitized = sanitizeForRole(doc, role);
  if (isCostRestricted(role)) {
    return deepStripPurchaseTotals(sanitized);
  }
  return sanitized;
}

const DEFAULT_USED_CHECKLIST = [
  { category: 'เครื่องยนต์', item: 'เสียงเครื่องยนต์ เดินเบา และการเร่ง', status: 'OK', note: '', estimatedCost: 0 },
  { category: 'เครื่องยนต์', item: 'การรั่วซึมน้ำมันเครื่องและระบบระบายความร้อน', status: 'OK', note: '', estimatedCost: 0 },
  { category: 'ช่วงล่าง', item: 'โช้คหน้า-หลัง ศูนย์รถ และคอพวงมาลัย', status: 'OK', note: '', estimatedCost: 0 },
  { category: 'ช่วงล่าง', item: 'ระบบเบรก ผ้าเบรก จานเบรก และยางหน้า-หลัง', status: 'OK', note: '', estimatedCost: 0 },
  { category: 'ระบบไฟ', item: 'แบตเตอรี่ ระบบสตาร์ท ไฟหน้า-หลัง และเรือนไมล์', status: 'OK', note: '', estimatedCost: 0 },
  { category: 'ตัวถัง', item: 'ชุดสีรอบคัน เฟรม และเบาะนั่ง', status: 'OK', note: '', estimatedCost: 0 },
  { category: 'เอกสาร', item: 'เลขตัวถัง เลขเครื่อง ตรงเล่มเขียว และชุดโอนครบ', status: 'OK', note: '', estimatedCost: 0 },
];

async function listPurchases(req, res, next) {
  try {
    const { docType, approvalStatus, receivedStatus, search, page = 1, limit = 30 } = req.query;
    const filter = {};
    if (req.user.role === 'SALES') {
      filter.docType = 'USED_APPRAISAL';
    } else if (docType) {
      filter.docType = docType;
    }
    if (approvalStatus) filter.approvalStatus = approvalStatus;
    if (receivedStatus) filter.receivedStatus = receivedStatus;
    if (search) {
      const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(escaped, 'i');
      filter.$or = [
        { docNo: rx },
        { 'vehicleInfo.vin': rx },
        { 'vehicleInfo.licensePlate': rx },
        { 'vehicleInfo.modelName': rx },
        { 'sellerInfo.name': rx },
      ];
    }

    const skip = (Number(page) - 1) * Number(limit);
    const [items, total] = await Promise.all([
      PurchaseAppraisal.find(filter)
        .populate('supplierId', 'name category phone')
        .populate('inspectedBy', 'fullName')
        .populate('approvedBy', 'fullName')
        .populate('createdBy', 'fullName role')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(Number(limit))
        .lean(),
      PurchaseAppraisal.countDocuments(filter),
    ]);

    res.json({
      success: true,
      data: maskPurchaseForRole(items, req.user.role),
      total,
      page: Number(page),
      limit: Number(limit),
    });
  } catch (err) {
    next(err);
  }
}

async function getPurchase(req, res, next) {
  try {
    const doc = await PurchaseAppraisal.findById(req.params.id)
      .populate('supplierId')
      .populate('sellerInfo.customerId')
      .populate('vehicleInfo.modelId')
      .populate('inspectedBy', 'fullName role')
      .populate('approvedBy', 'fullName role')
      .populate('createdBy', 'fullName role')
      .populate('linkedVehicleId', 'vin engineNo status licensePlate licenseProvince brand color year modelSnapshot')
      .lean();
    if (!doc) throw createError(404, 'ไม่พบเอกสารใบที่ 1 / ใบสั่งซื้อ');
    if (req.user.role === 'SALES' && doc.docType !== 'USED_APPRAISAL') {
      throw createError(403, 'ฝ่ายขายสามารถเข้าดูได้เฉพาะใบประเมินรถมือ 2 เท่านั้น');
    }

    res.json({
      success: true,
      data: maskPurchaseForRole(doc, req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function createPurchase(req, res, next) {
  try {
    const {
      docType,
      supplierId,
      sellerInfo,
      isTradeIn = false,
      vehicleInfo,
      items = [],
      marketComparePrice = 0,
      requestedBuyPrice = 0,
      maxBuyPrice = 0,
      note = '',
      photos = [],
    } = req.body;

    if (!['USED_APPRAISAL', 'NEW_BIKE_PO', 'PARTS_PO'].includes(docType)) {
      throw createError(400, 'ประเภทเอกสารไม่ถูกต้อง');
    }

    // Sales can ONLY open a USED_APPRAISAL lead for trade-in (cannot create PO or set buy price)
    if (req.user.role === 'SALES' && docType !== 'USED_APPRAISAL') {
      throw createError(403, 'ฝ่ายขายสามารถเปิดได้เฉพาะใบประเมินรถตีเทิร์นมือ 2 เท่านั้น');
    }

    const prefix = DOC_PREFIXES[docType] || 'APR';
    const docNo = await generateDocNo(prefix);

    let payload = {
      docNo,
      docType,
      supplierId: supplierId || undefined,
      sellerInfo: sellerInfo || {},
      isTradeIn: Boolean(isTradeIn),
      photos,
      note,
      createdBy: req.user._id,
    };

    if (docType === 'USED_APPRAISAL') {
      let enrichedVehicle = { ...(vehicleInfo || {}) };
      if (enrichedVehicle.modelId) {
        const bm = await BikeModel.findById(enrichedVehicle.modelId).lean();
        if (bm) {
          enrichedVehicle.brand = bm.brand;
          enrichedVehicle.modelName = bm.modelName;
          enrichedVehicle.subModel = bm.subModel || '';
        }
      }
      const isSalesLead = req.user.role === 'SALES';
      const buyPrice = isSalesLead ? 0 : Number(requestedBuyPrice || 0);

      payload.vehicleInfo = enrichedVehicle;
      payload.inspectionChecklist = DEFAULT_USED_CHECKLIST;
      payload.marketComparePrice = isSalesLead ? 0 : Number(marketComparePrice || 0);
      payload.requestedBuyPrice = buyPrice;
      payload.maxBuyPrice = isSalesLead ? 0 : Number(maxBuyPrice || 0);
      payload.totalAmount = buyPrice;
      payload.approvalStatus = buyPrice > 0 ? 'PENDING' : 'DRAFT';
    } else {
      if (!Array.isArray(items) || items.length === 0) {
        throw createError(400, 'กรุณาเพิ่มรายการสั่งซื้ออย่างน้อย 1 รายการ');
      }
      const builtItems = [];
      let totalAmount = 0;

      for (const raw of items) {
        const qty = Math.max(1, Number(raw.qty || 1));
        const unitCost = Math.max(0, Number(raw.unitCost || 0));
        const totalCost = round2(qty * unitCost);
        totalAmount += totalCost;

        if (docType === 'NEW_BIKE_PO') {
          const bm = raw.bikeModelId ? await BikeModel.findById(raw.bikeModelId).lean() : null;
          builtItems.push({
            bikeModelId: bm?._id || raw.bikeModelId,
            brand: bm?.brand || raw.brand || 'HONDA',
            modelSnapshot: bm ? `${bm.modelName} ${bm.subModel || ''}`.trim() : raw.name,
            color: raw.color || '',
            name: bm
              ? `${bm.brand} ${bm.modelName} ${bm.subModel || ''} (${raw.color || '-'})`.trim()
              : raw.name,
            qty,
            receivedQty: 0,
            unitCost,
            totalCost,
          });
        } else {
          const prod = raw.productId ? await Product.findById(raw.productId).lean() : null;
          builtItems.push({
            productId: prod?._id || raw.productId,
            sku: prod?.sku || raw.sku || '',
            name: prod?.name || raw.name,
            qty,
            receivedQty: 0,
            unitCost,
            totalCost,
          });
        }
      }

      payload.items = builtItems;
      payload.totalAmount = round2(totalAmount);
      payload.approvalStatus = 'PENDING';
    }

    const created = await PurchaseAppraisal.create(payload);

    await logAudit({
      user: req.user,
      action: `CREATE_${docType}`,
      entity: 'PurchaseAppraisal',
      entityId: created._id,
      docNo: created.docNo,
      after: { docType, approvalStatus: created.approvalStatus, totalAmount: created.totalAmount },
    });

    res.status(201).json({
      success: true,
      message: `สร้างเอกสารเลขที่ ${created.docNo} เรียบร้อยแล้ว`,
      data: maskPurchaseForRole(created.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function submitInspection(req, res, next) {
  try {
    const doc = await PurchaseAppraisal.findById(req.params.id);
    if (!doc) throw createError(404, 'ไม่พบเอกสารใบประเมิน');
    if (doc.docType !== 'USED_APPRAISAL') {
      throw createError(400, 'ฟังก์ชันนี้ใช้ได้เฉพาะใบประเมินรถมือ 2 (ใบที่ 1)');
    }

    const { inspectionChecklist, estimatedReconCost, photos, vehicleInfo, note } = req.body;

    if (Array.isArray(inspectionChecklist)) {
      doc.inspectionChecklist = inspectionChecklist;
      const checklistSum = inspectionChecklist.reduce(
        (sum, r) => sum + Number(r.estimatedCost || 0),
        0
      );
      doc.estimatedReconCost =
        estimatedReconCost !== undefined ? Number(estimatedReconCost) : checklistSum;
    } else if (estimatedReconCost !== undefined) {
      doc.estimatedReconCost = Number(estimatedReconCost);
    }

    if (Array.isArray(photos)) {
      doc.photos = photos;
    }
    if (vehicleInfo) {
      doc.vehicleInfo = { ...doc.vehicleInfo.toObject(), ...vehicleInfo };
    }
    if (note !== undefined) doc.note = note;

    doc.inspectionCompleted = true;
    doc.inspectedBy = req.user._id;
    doc.inspectedAt = new Date();
    await doc.save();

    await logAudit({
      user: req.user,
      action: 'SUBMIT_APPRAISAL_INSPECTION',
      entity: 'PurchaseAppraisal',
      entityId: doc._id,
      docNo: doc.docNo,
      after: { inspectionCompleted: true, estimatedReconCost: doc.estimatedReconCost },
    });

    res.json({
      success: true,
      message: 'บันทึกผลตรวจสภาพรถมือ 2 และงบประเมินซ่อมเรียบร้อยแล้ว',
      data: maskPurchaseForRole(doc.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function submitPricing(req, res, next) {
  try {
    const doc = await PurchaseAppraisal.findById(req.params.id);
    if (!doc) throw createError(404, 'ไม่พบเอกสารใบประเมิน');
    if (doc.docType !== 'USED_APPRAISAL') {
      throw createError(400, 'ฟังก์ชันนี้ใช้ได้เฉพาะใบประเมินรถมือ 2 (ใบที่ 1)');
    }
    if (doc.approvalStatus === 'APPROVED') {
      throw createError(400, 'เอกสารนี้ได้รับอนุมัติแล้ว ไม่สามารถแก้ไขราคาเสนอซื้อได้');
    }

    const { marketComparePrice, requestedBuyPrice, maxBuyPrice, expectedSellingPrice, note } =
      req.body;

    if (marketComparePrice !== undefined) doc.marketComparePrice = Number(marketComparePrice);
    if (requestedBuyPrice !== undefined) {
      doc.requestedBuyPrice = Number(requestedBuyPrice);
      doc.totalAmount = Number(requestedBuyPrice);
    }
    if (maxBuyPrice !== undefined) doc.maxBuyPrice = Number(maxBuyPrice);
    if (expectedSellingPrice !== undefined) {
      doc.vehicleInfo.expectedSellingPrice = Number(expectedSellingPrice);
    }
    if (note !== undefined) doc.note = note;

    if (doc.requestedBuyPrice <= 0) {
      throw createError(400, 'กรุณาระบุราคาขออนุมัติซื้อเข้ามากกว่า 0 บาท');
    }

    doc.approvalStatus = 'PENDING';
    await doc.save();

    await logAudit({
      user: req.user,
      action: 'SUBMIT_APPRAISAL_PRICING',
      entity: 'PurchaseAppraisal',
      entityId: doc._id,
      docNo: doc.docNo,
      after: {
        marketComparePrice: doc.marketComparePrice,
        requestedBuyPrice: doc.requestedBuyPrice,
        maxBuyPrice: doc.maxBuyPrice,
        approvalStatus: doc.approvalStatus,
      },
    });

    res.json({
      success: true,
      message: 'ส่งราคาเสนอซื้อเข้าศูนย์อนุมัติ (ฝ่ายบริหาร) เรียบร้อยแล้ว',
      data: maskPurchaseForRole(doc.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

/**
 * Receive approved Doc 1 / New Bike PO / Parts PO into Inventory
 * - USED_APPRAISAL -> creates Vehicle (IN_PREP) + opens Doc 2 (USED_RECON) + AP_SUPPLIER
 * - NEW_BIKE_PO -> creates Vehicles (IN_PREP) with VIN/EngineNo + opens Doc 2 (NEW_PDI) + AP_SUPPLIER
 * - PARTS_PO -> updates Product.sellableQty & weighted avgCost + StockMovement (PO_IN) + AP_SUPPLIER
 */
async function receivePurchase(req, res, next) {
  try {
    const doc = await PurchaseAppraisal.findById(req.params.id).populate('supplierId');
    if (!doc) throw createError(404, 'ไม่พบเอกสารใบสั่งซื้อ / ใบประเมิน');

    if (doc.approvalStatus !== 'APPROVED') {
      throw createError(400, 'ไม่สามารถรับของเข้าคลังได้ เนื่องจากเอกสารยังไม่ได้รับการอนุมัติจากฝ่ายบริหาร');
    }
    if (doc.receivedStatus === 'RECEIVED') {
      throw createError(400, 'เอกสารนี้รับของเข้าคลังครบถ้วนแล้ว');
    }

    const createdVehicles = [];
    const createdPreps = [];
    let apItems = [];
    let apTotal = 0;

    if (doc.docType === 'USED_APPRAISAL') {
      const { vin, engineNo, mileage, licensePlate, licenseProvince, sellingPrice, color, year } = req.body;
      const finalVin = String(vin || doc.vehicleInfo.vin || '').trim().toUpperCase();
      const finalEngine = String(engineNo || doc.vehicleInfo.engineNo || '').trim().toUpperCase();
      const finalPlate = licensePlate !== undefined ? String(licensePlate).trim() : doc.vehicleInfo.licensePlate || '';
      const finalProvince =
        licenseProvince !== undefined
          ? String(licenseProvince).trim()
          : doc.vehicleInfo.licenseProvince || '';

      if (!finalVin || !finalEngine) {
        throw createError(400, 'กรุณาระบุเลขตัวถัง (VIN) และเลขเครื่องยนต์ให้ครบก่อนรับรถเข้าคลัง');
      }

      const bm = doc.vehicleInfo.modelId
        ? await BikeModel.findById(doc.vehicleInfo.modelId).lean()
        : null;

      let vehicle = doc.linkedVehicleId ? await Vehicle.findById(doc.linkedVehicleId) : null;
      if (!vehicle) {
        vehicle = await Vehicle.create({
          vin: finalVin,
          engineNo: finalEngine,
          brand: doc.vehicleInfo.brand || bm?.brand || 'HONDA',
          modelId: bm?._id || doc.vehicleInfo.modelId,
          modelSnapshot: {
            modelName: bm?.modelName || doc.vehicleInfo.modelName || 'ไม่ระบุรุ่น',
            subModel: bm?.subModel || doc.vehicleInfo.subModel || '',
            modelCode: bm?.modelCode || '',
            cc: bm?.cc || 0,
          },
          color: color || doc.vehicleInfo.color || 'ไม่ระบุ',
          year: Number(year || doc.vehicleInfo.year || new Date().getFullYear()),
          condition: 'USED',
          mileage: Number(mileage ?? doc.vehicleInfo.mileage ?? 0),
          licensePlate: finalPlate,
          licenseProvince: finalProvince,
          status: 'IN_PREP',
          sourceAppraisalId: doc._id,
          receivedAt: new Date(),
          costSummary: {
            purchaseCost: Number(doc.requestedBuyPrice || 0),
          },
          sellingPrice: Number(sellingPrice || doc.vehicleInfo.expectedSellingPrice || 0),
          photos: (doc.photos || []).map((p) => ({
            fileId: p.fileId,
            caption: p.caption || 'รูปตอนประเมินรับซื้อ',
            uploadedAt: p.uploadedAt || new Date(),
          })),
        });
      } else {
        vehicle.status = 'IN_PREP';
        vehicle.receivedAt = new Date();
        await vehicle.save();
      }

      doc.vehicleInfo.licensePlate = finalPlate;
      doc.vehicleInfo.licenseProvince = finalProvince;
      doc.linkedVehicleId = vehicle._id;
      doc.receivedStatus = 'RECEIVED';
      await doc.save();

      // Auto-open Doc 2 (USED_RECON)
      const prepDoc = await VehiclePrep.create({
        docNo: await generateDocNo('PRP'),
        vehicleId: vehicle._id,
        prepType: 'USED_RECON',
        checklistItems: [
          { item: 'ตรวจเช็กเลขตัวถัง/เลขเครื่องและเอกสารเล่มเขียว', checked: false },
          { item: 'ตรวจซ่อม/เก็บงานตามรายการประเมินใบที่ 1', checked: false },
          { item: 'เปลี่ยนถ่ายน้ำมันเครื่องและเช็กระบบเบรก-ไฟ', checked: false },
          { item: 'ล้างขัดสีและตรวจ QC ก่อนขึ้นขาย', checked: false },
        ],
        qcStatus: 'IN_PROGRESS',
        createdBy: req.user._id,
      });

      createdVehicles.push(vehicle);
      createdPreps.push(prepDoc);

      apTotal = Number(doc.requestedBuyPrice || 0);
      apItems = [
        {
          description: `รับซื้อรถมือ 2 ${vehicle.brand} ${vehicle.modelSnapshot.modelName} VIN: ${vehicle.vin}`,
          qty: 1,
          unitPrice: apTotal,
          amount: apTotal,
        },
      ];
    } else if (doc.docType === 'NEW_BIKE_PO') {
      const { receivedUnits } = req.body;
      if (!Array.isArray(receivedUnits) || receivedUnits.length === 0) {
        throw createError(400, 'กรุณาระบุเลขตัวถัง (VIN) และเลขเครื่องยนต์ของรถใหม่ที่รับเข้า');
      }

      // Pre-validate all VIN/Engine numbers before creating any vehicle records
      const seenVins = new Set();
      for (const unit of receivedUnits) {
        const vStr = String(unit.vin || '').trim().toUpperCase();
        const eStr = String(unit.engineNo || '').trim().toUpperCase();
        if (!vStr || !eStr) {
          throw createError(400, 'กรุณาระบุเลขตัวถัง (VIN) และเลขเครื่องยนต์ให้ครบทุกคัน');
        }
        if (seenVins.has(vStr)) {
          throw createError(400, `พบเลขตัวถัง (VIN) ซ้ำกันในรายการรับเข้า: ${vStr}`);
        }
        seenVins.add(vStr);
      }

      // Pre-validate PO item capacities & compute exact ex-VAT unit cost per bike (matches AP subtotal -> 1301)
      const countByItem = new Map();
      const resolvedUnits = [];
      let grossBikeSum = 0;
      for (const unit of receivedUnits) {
        const poItem = doc.items.id(unit.itemId);
        if (!poItem) throw createError(400, 'ไม่พบรายการรถใน PO');
        const nextCount = (countByItem.get(String(poItem._id)) || 0) + 1;
        if (poItem.receivedQty + nextCount > poItem.qty) {
          throw createError(400, `รายการ ${poItem.name} รับเข้าเกินจำนวนสั่งซื้อ`);
        }
        countByItem.set(String(poItem._id), nextCount);
        const grossCost = round2(Number(poItem.unitCost || 0));
        grossBikeSum = round2(grossBikeSum + grossCost);
        resolvedUnits.push({ unit, poItem, grossCost });
      }
      const bikeVat = calculateVAT({ amount: grossBikeSum, vatMode: 'INCLUSIVE' });
      const exVatBikeCosts = allocateProportionally(
        bikeVat.subtotal,
        resolvedUnits.map((u) => u.grossCost)
      );

      for (let i = 0; i < resolvedUnits.length; i += 1) {
        const { unit, poItem, grossCost } = resolvedUnits[i];
        const exVatCost = exVatBikeCosts[i];

        const bm = poItem.bikeModelId ? await BikeModel.findById(poItem.bikeModelId).lean() : null;
        const vehicle = await Vehicle.create({
          vin: String(unit.vin || '').trim().toUpperCase(),
          engineNo: String(unit.engineNo || '').trim().toUpperCase(),
          brand: bm?.brand || poItem.brand || 'HONDA',
          modelId: bm?._id || poItem.bikeModelId,
          modelSnapshot: {
            modelName: bm?.modelName || poItem.modelSnapshot || poItem.name,
            subModel: bm?.subModel || '',
            modelCode: bm?.modelCode || '',
            cc: bm?.cc || 0,
          },
          color: unit.color || poItem.color || 'มาตรฐาน',
          year: Number(unit.year || new Date().getFullYear()),
          condition: 'NEW',
          mileage: 0,
          status: 'IN_PREP',
          sourceAppraisalId: doc._id,
          receivedAt: new Date(),
          costSummary: {
            purchaseCost: exVatCost,
          },
          sellingPrice: Number(unit.sellingPrice || bm?.standardPrice || 0),
        });

        const prepDoc = await VehiclePrep.create({
          docNo: await generateDocNo('PRP'),
          vehicleId: vehicle._id,
          prepType: 'NEW_PDI',
          checklistItems: [
            { item: 'ตรวจเช็กเลขตัวถังและเลขเครื่องตรงใบคุมรถ', checked: false },
            { item: 'ตรวจสภาพสีภายนอกและอุปกรณ์ติดรถครบถ้วน', checked: false },
            { item: 'เติมประจุแบตเตอรี่และตรวจระบบไฟ-กุญแจ 2 ชุด', checked: false },
            { item: 'ตรวจลมยาง ระบบเบรก และทดสอบสตาร์ท (PDI)', checked: false },
          ],
          qcStatus: 'IN_PROGRESS',
          createdBy: req.user._id,
        });

        poItem.receivedQty += 1;
        createdVehicles.push(vehicle);
        createdPreps.push(prepDoc);

        apTotal = round2(apTotal + grossCost);
        apItems.push({
          description: `รถใหม่ ${vehicle.brand} ${vehicle.modelSnapshot.modelName} (${vehicle.color}) VIN: ${vehicle.vin}`,
          qty: 1,
          unitPrice: grossCost,
          amount: grossCost,
        });
      }

      const allDone = doc.items.every((i) => i.receivedQty >= i.qty);
      doc.receivedStatus = allDone ? 'RECEIVED' : 'PARTIAL';
      await doc.save();
    } else if (doc.docType === 'PARTS_PO') {
      const { receivedItems } = req.body;
      if (!Array.isArray(receivedItems) || receivedItems.length === 0) {
        throw createError(400, 'กรุณาระบุจำนวนสินค้าที่รับเข้าคลัง');
      }
      const totalReceiving = receivedItems.reduce((s, r) => s + Math.max(0, Number(r.qty || 0)), 0);
      if (totalReceiving <= 0) {
        throw createError(400, 'กรุณาระบุจำนวนรับเข้าอย่างน้อย 1 ชิ้น');
      }

      // Pre-validate items, cache Product docs (prevents duplicate-SKU lost updates), and allocate ex-VAT cost (matches 1302)
      const productCache = new Map();
      const qtyByItem = new Map();
      const resolvedParts = [];
      let grossPartsSum = 0;
      for (const r of receivedItems) {
        const poItem = doc.items.id(r.itemId);
        if (!poItem) throw createError(400, 'ไม่พบรายการสินค้าใน PO');
        const receiveQty = Number(r.qty || 0);
        if (receiveQty <= 0) continue;
        const nextQty = (qtyByItem.get(String(poItem._id)) || 0) + receiveQty;
        if (poItem.receivedQty + nextQty > poItem.qty) {
          throw createError(
            400,
            `จำนวนรับเข้าของ ${poItem.name} เกินยอดสั่งซื้อ (ค้างรับ ${poItem.qty - poItem.receivedQty})`
          );
        }
        qtyByItem.set(String(poItem._id), nextQty);
        const pid = String(poItem.productId);
        let product = productCache.get(pid);
        if (!product) {
          product = await Product.findById(poItem.productId);
          if (!product) throw createError(404, `ไม่พบสินค้า ${poItem.name} ในคลัง`);
          productCache.set(pid, product);
        }
        const grossLineAmt = round2(receiveQty * Number(poItem.unitCost || 0));
        grossPartsSum = round2(grossPartsSum + grossLineAmt);
        resolvedParts.push({ poItem, product, receiveQty, grossLineAmt });
      }

      const partsVat = calculateVAT({ amount: grossPartsSum, vatMode: 'INCLUSIVE' });
      const exVatPartAmts = allocateProportionally(
        partsVat.subtotal,
        resolvedParts.map((p) => p.grossLineAmt)
      );

      for (let i = 0; i < resolvedParts.length; i += 1) {
        const { poItem, product, receiveQty, grossLineAmt } = resolvedParts[i];
        const exVatLineAmt = exVatPartAmts[i];
        const exVatUnitCost = receiveQty > 0 ? round2(exVatLineAmt / receiveQty) : 0;

        // Weighted average cost update (ex-VAT so sellableQty * avgCost matches GL 1302)
        const oldQty = Number(product.sellableQty || 0);
        const oldAvg = Number(product.avgCost || 0);
        const newTotalQty = oldQty + receiveQty;
        product.avgCost =
          newTotalQty > 0 ? round2((oldQty * oldAvg + exVatLineAmt) / newTotalQty) : exVatUnitCost;
        product.sellableQty = newTotalQty;

        await StockMovement.create({
          docNo: doc.docNo,
          productId: product._id,
          type: 'PO_IN',
          bucket: 'SELLABLE',
          qtyChange: receiveQty,
          unitCost: exVatUnitCost,
          refDocType: 'PurchaseAppraisal',
          refDocId: doc._id,
          refDocNo: doc.docNo,
          performedBy: req.user._id,
          note: `รับสินค้าเข้าคลังตามใบสั่งซื้อ ${doc.docNo}`,
          approvalStatus: 'APPROVED',
        });

        poItem.receivedQty += receiveQty;
        apTotal = round2(apTotal + grossLineAmt);
        apItems.push({
          description: `${product.sku} - ${product.name}`,
          qty: receiveQty,
          unitPrice: Number(poItem.unitCost || 0),
          amount: grossLineAmt,
        });
      }

      for (const prod of productCache.values()) {
        await prod.save();
      }

      const allDone = doc.items.every((i) => i.receivedQty >= i.qty);
      doc.receivedStatus = allDone ? 'RECEIVED' : 'PARTIAL';
      await doc.save();
    }

    // Create AP_SUPPLIER payable document automatically for accounting
    let createdApDoc = null;
    if (apTotal > 0 && !doc.isTradeIn) {
      const vatMode = doc.docType === 'USED_APPRAISAL' ? 'NO_VAT' : 'INCLUSIVE';
      const vat = calculateVAT({ amount: apTotal, vatMode });
      const partyName = doc.supplierId?.name || doc.sellerInfo?.name || 'ผู้ขาย/คู่ค้า';
      createdApDoc = await AccountingDoc.create({
        docNo: await generateDocNo('APS'),
        docType: 'AP_SUPPLIER',
        refType: 'PurchaseAppraisal',
        refId: doc._id,
        refDocNo: doc.docNo,
        partyName,
        partyTaxId: doc.supplierId?.taxId || doc.sellerInfo?.idCard || '',
        partyAddress: doc.supplierId?.address || doc.sellerInfo?.address || '',
        partyPhone: doc.supplierId?.phone || doc.sellerInfo?.phone || '',
        items: apItems,
        vatMode,
        subtotal: vat.subtotal,
        vatAmount: vat.vatAmount,
        grandTotal: vat.grandTotal,
        paidAmount: 0,
        status: 'UNPAID',
        dueDate: new Date(Date.now() + 30 * 86400000),
        note: `ตั้งเจ้าหนี้อัตโนมัติจากการรับของตามเอกสาร ${doc.docNo}`,
        issuedBy: req.user._id,
      });
    }

    await postPurchaseReceive({
      purchase: doc,
      apDoc: createdApDoc,
      apTotal,
      vehicles: createdVehicles,
      user: req.user,
    });

    await logAudit({
      user: req.user,
      action: 'RECEIVE_PURCHASE',
      entity: 'PurchaseAppraisal',
      entityId: doc._id,
      docNo: doc.docNo,
      after: {
        receivedStatus: doc.receivedStatus,
        vehiclesCreated: createdVehicles.map((v) => v.vin),
        prepsCreated: createdPreps.map((p) => p.docNo),
      },
    });

    res.json({
      success: true,
      message: `รับของเข้าคลังตามเอกสาร ${doc.docNo} เรียบร้อยแล้ว${
        createdPreps.length ? ` (เปิดใบตรวจรับ/เตรียมรถอัตโนมัติ ${createdPreps.length} ใบ)` : ''
      }`,
      data: maskPurchaseForRole(
        {
          purchase: doc.toObject(),
          createdVehicles,
          createdPreps,
        },
        req.user.role
      ),
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listPurchases,
  getPurchase,
  createPurchase,
  submitInspection,
  submitPricing,
  receivePurchase,
};
