const Vehicle = require('../models/Vehicle');
const PurchaseAppraisal = require('../models/PurchaseAppraisal');
const VehiclePrep = require('../models/VehiclePrep');
const SalesDeal = require('../models/SalesDeal');
const Delivery = require('../models/Delivery');
const Setting = require('../models/Setting');
const { DEFAULT_SHOP_PROFILE } = require('../config/constants');
const { sanitizeForRole, isCostRestricted } = require('../utils/sanitize');
const { recalculateVehicleCost } = require('../services/costingService');
const { postVehicleOtherCostAdjust } = require('../services/ledgerService');
const { logAudit } = require('../utils/audit');
const { createError } = require('../middlewares/errorHandler');

async function listVehicles(req, res, next) {
  try {
    const { status, brand, condition, search, agingOnly, page = 1, limit = 30 } = req.query;
    const settings =
      (await Setting.findOne({ key: 'SHOP_PROFILE' }).lean()) || DEFAULT_SHOP_PROFILE;
    const agingDays = settings.agingThresholdDays || 45;

    const filter = {};
    if (status) {
      filter.status = status.includes(',') ? { $in: status.split(',') } : status;
    }
    if (brand) filter.brand = brand;
    if (condition) filter.condition = condition;
    if (agingOnly === 'true') {
      filter.status = { $in: ['READY_FOR_SALE', 'IN_PREP', 'WAIT_RECEIVING'] };
      filter.receivedAt = { $lte: new Date(Date.now() - agingDays * 86400000) };
    }
    if (search) {
      const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const rx = new RegExp(escaped, 'i');
      filter.$or = [
        { vin: rx },
        { engineNo: rx },
        { licensePlate: rx },
        { color: rx },
        { 'modelSnapshot.modelName': rx },
        { 'modelSnapshot.subModel': rx },
      ];
    }

    const skip = (Number(page) - 1) * Number(limit);
    const [items, total] = await Promise.all([
      Vehicle.find(filter).sort({ createdAt: -1 }).skip(skip).limit(Number(limit)).lean(),
      Vehicle.countDocuments(filter),
    ]);

    const enriched = items.map((v) => ({
      ...v,
      agingDays: Math.max(
        0,
        Math.floor((Date.now() - new Date(v.receivedAt || v.createdAt).getTime()) / 86400000)
      ),
      isAging:
        ['READY_FOR_SALE', 'IN_PREP', 'WAIT_RECEIVING'].includes(v.status) &&
        Math.floor((Date.now() - new Date(v.receivedAt || v.createdAt).getTime()) / 86400000) >=
          agingDays,
    }));

    res.json({
      success: true,
      data: sanitizeForRole(enriched, req.user.role),
      total,
      page: Number(page),
      limit: Number(limit),
      agingThresholdDays: agingDays,
    });
  } catch (err) {
    next(err);
  }
}

async function getVehicleDetail(req, res, next) {
  try {
    const vehicle = await Vehicle.findById(req.params.id)
      .populate('modelId')
      .populate('sourceAppraisalId', 'docNo docType approvalStatus approvedAt')
      .lean();
    if (!vehicle) throw createError(404, 'ไม่พบข้อมูลรถในระบบ');

    const [preps, deals, delivery] = await Promise.all([
      VehiclePrep.find({ vehicleId: vehicle._id })
        .populate('inspectedBy', 'fullName')
        .sort({ createdAt: -1 })
        .lean(),
      SalesDeal.find({ vehicleId: vehicle._id })
        .populate('customerId', 'fullName phone')
        .populate('salesPersonId', 'fullName')
        .sort({ createdAt: -1 })
        .lean(),
      Delivery.findOne({ vehicleId: vehicle._id }).populate('deliveredBy', 'fullName').lean(),
    ]);

    res.json({
      success: true,
      data: sanitizeForRole({ vehicle, preps, deals, delivery }, req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function updateVehicle(req, res, next) {
  try {
    const vehicle = await Vehicle.findById(req.params.id);
    if (!vehicle) throw createError(404, 'ไม่พบข้อมูลรถในระบบ');

    const before = vehicle.toObject();
    const {
      licensePlate,
      licenseProvince,
      mileage,
      color,
      sellingPrice,
      docsTracking,
      status,
      otherCost,
      photos,
    } = req.body;

    // HARD LOCK #2: Cannot set vehicle READY_FOR_SALE without Doc 1 APPROVED + Doc 2 QC_PASSED
    if (status && status === 'READY_FOR_SALE' && vehicle.status !== 'READY_FOR_SALE') {
      if (vehicle.sourceAppraisalId) {
        const doc1 = await PurchaseAppraisal.findById(vehicle.sourceAppraisalId);
        if (!doc1 || doc1.approvalStatus !== 'APPROVED') {
          throw createError(
            400,
            'ไม่สามารถเปลี่ยนสถานะเป็น "พร้อมขาย" ได้ เนื่องจากเอกสารใบที่ 1 (ใบประเมิน/PO) ยังไม่ได้รับอนุมัติ'
          );
        }
      }
      const passedPrep = await VehiclePrep.findOne({
        vehicleId: vehicle._id,
        prepType: { $in: ['NEW_PDI', 'USED_RECON'] },
        qcStatus: 'QC_PASSED',
      });
      if (!passedPrep) {
        throw createError(
          400,
          'ไม่สามารถเปลี่ยนสถานะเป็น "พร้อมขาย" ได้ เนื่องจากรถคันนี้ยังไม่ผ่านการตรวจ QC ในเอกสารใบที่ 2 (ใบตรวจรับและเตรียมรถ)'
        );
      }
    }

    if (licensePlate !== undefined) vehicle.licensePlate = licensePlate;
    if (licenseProvince !== undefined) vehicle.licenseProvince = String(licenseProvince || '').trim();
    if (mileage !== undefined) vehicle.mileage = Number(mileage);
    if (color !== undefined) vehicle.color = color;

    if (sellingPrice !== undefined) {
      if (!['MANAGEMENT', 'PURCHASING', 'ACCOUNTING'].includes(req.user.role)) {
        throw createError(403, 'เฉพาะฝ่ายบริหาร จัดซื้อ หรือบัญชีเท่านั้นที่แก้ไขราคาตั้งขายได้');
      }
      vehicle.sellingPrice = Number(sellingPrice);
    }

    let otherCostDelta = 0;
    if (otherCost !== undefined) {
      if (isCostRestricted(req.user.role)) {
        throw createError(403, 'สิทธิ์ของท่านไม่สามารถแก้ไขข้อมูลต้นทุนรถได้');
      }
      const prevOther = Number(vehicle.costSummary?.otherCost || 0);
      const nextOther = Math.max(0, Number(otherCost || 0));
      otherCostDelta = Math.round((nextOther - prevOther) * 100) / 100;
      vehicle.costSummary.otherCost = nextOther;
    }

    if (docsTracking) {
      vehicle.docsTracking = {
        ...vehicle.docsTracking.toObject(),
        ...docsTracking,
      };
    }

    if (Array.isArray(photos)) {
      vehicle.photos = photos;
    }

    if (status && ['MANAGEMENT', 'INVENTORY'].includes(req.user.role)) {
      if (vehicle.status === 'DELIVERED' && status !== 'DELIVERED') {
        throw createError(400, 'ไม่สามารถเปลี่ยนสถานะของรถที่ส่งมอบไปแล้วได้');
      }
      if (status === 'DELIVERED' && vehicle.status !== 'DELIVERED') {
        throw createError(400, 'ห้ามเปลี่ยนสถานะเป็น "ส่งมอบแล้ว" โดยตรง กรุณาดำเนินการผ่านใบที่ 4 (ใบส่งมอบรถ)');
      }
      if (status === 'READY_FOR_DELIVERY') {
        throw createError(
          400,
          'ห้ามเปลี่ยนสถานะเป็น "พร้อมส่งมอบ" โดยตรง ระบบจะอัปเดตให้อัตโนมัติเมื่อผ่านไฟแนนซ์ QC และบัญชีใบที่ 3'
        );
      }
      vehicle.status = status;
    }

    await vehicle.save();

    if (otherCost !== undefined) {
      await recalculateVehicleCost(vehicle._id);
      if (Math.abs(otherCostDelta) > 0.009) {
        await postVehicleOtherCostAdjust({ vehicle, delta: otherCostDelta, user: req.user });
      }
    }

    await logAudit({
      user: req.user,
      action: 'UPDATE_VEHICLE',
      entity: 'Vehicle',
      entityId: vehicle._id,
      docNo: vehicle.vin,
      before: { status: before.status, sellingPrice: before.sellingPrice, docsTracking: before.docsTracking },
      after: { status: vehicle.status, sellingPrice: vehicle.sellingPrice, docsTracking: vehicle.docsTracking },
    });

    const fresh = await Vehicle.findById(vehicle._id).lean();
    res.json({
      success: true,
      message: 'อัปเดตข้อมูลรถเรียบร้อยแล้ว',
      data: sanitizeForRole(fresh, req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

async function addVehiclePhotos(req, res, next) {
  try {
    const vehicle = await Vehicle.findById(req.params.id);
    if (!vehicle) throw createError(404, 'ไม่พบข้อมูลรถในระบบ');

    const { photos } = req.body;
    if (!Array.isArray(photos) || !photos.length) {
      throw createError(400, 'กรุณาระบุรายการรูปภาพที่ต้องการแนบ');
    }

    for (const p of photos) {
      vehicle.photos.push({
        fileId: p.fileId,
        caption: p.caption || '',
        uploadedAt: new Date(),
        uploadedBy: req.user._id,
      });
    }
    await vehicle.save();

    res.json({
      success: true,
      message: 'บันทึกรูปภาพรถเรียบร้อยแล้ว',
      data: sanitizeForRole(vehicle.toObject(), req.user.role),
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { listVehicles, getVehicleDetail, updateVehicle, addVehiclePhotos };
