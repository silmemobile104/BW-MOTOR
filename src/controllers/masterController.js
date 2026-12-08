const bcrypt = require('bcryptjs');
const User = require('../models/User');
const BikeModel = require('../models/BikeModel');
const FinanceCompany = require('../models/FinanceCompany');
const Customer = require('../models/Customer');
const Supplier = require('../models/Supplier');
const Setting = require('../models/Setting');
const { DEFAULT_SHOP_PROFILE } = require('../config/constants');
const { getDriveStatus } = require('../services/driveService');
const { logAudit } = require('../utils/audit');
const { createError } = require('../middlewares/errorHandler');

// --- USERS (MANAGEMENT ONLY) ---
async function listUsers(req, res, next) {
  try {
    const users = await User.find().select('-passwordHash').sort({ createdAt: 1 }).lean();
    res.json({ success: true, data: users });
  } catch (err) {
    next(err);
  }
}

async function createUser(req, res, next) {
  try {
    const { username, password, fullName, role, isActive = true } = req.body;
    if (!password || String(password).length < 6) {
      throw createError(400, 'กรุณากำหนดรหัสผ่านอย่างน้อย 6 ตัวอักษร');
    }
    const passwordHash = await bcrypt.hash(String(password), 10);
    const user = await User.create({ username, passwordHash, fullName, role, isActive });
    await logAudit({
      user: req.user,
      action: 'CREATE_USER',
      entity: 'User',
      entityId: user._id,
      after: { username: user.username, fullName: user.fullName, role: user.role },
    });
    const out = user.toObject();
    delete out.passwordHash;
    res.status(201).json({ success: true, message: 'เพิ่มบัญชีพนักงานสำเร็จ', data: out });
  } catch (err) {
    next(err);
  }
}

async function updateUser(req, res, next) {
  try {
    const { fullName, role, isActive, newPassword } = req.body;
    const user = await User.findById(req.params.id);
    if (!user) throw createError(404, 'ไม่พบบัญชีพนักงาน');

    const before = { fullName: user.fullName, role: user.role, isActive: user.isActive };
    if (fullName !== undefined) user.fullName = fullName;
    if (role !== undefined) user.role = role;
    if (isActive !== undefined) user.isActive = Boolean(isActive);
    if (newPassword && String(newPassword).length >= 6) {
      user.passwordHash = await bcrypt.hash(String(newPassword), 10);
    }

    await user.save();
    await logAudit({
      user: req.user,
      action: 'UPDATE_USER',
      entity: 'User',
      entityId: user._id,
      before,
      after: { fullName: user.fullName, role: user.role, isActive: user.isActive },
    });

    const out = user.toObject();
    delete out.passwordHash;
    res.json({ success: true, message: 'อัปเดตข้อมูลพนักงานสำเร็จ', data: out });
  } catch (err) {
    next(err);
  }
}

// --- BIKE MODELS ---
async function listBikeModels(req, res, next) {
  try {
    const { brand, search } = req.query;
    const filter = {};
    if (brand) filter.brand = brand;
    if (search) {
      const rx = new RegExp(String(search).trim(), 'i');
      filter.$or = [{ modelName: rx }, { subModel: rx }, { modelCode: rx }];
    }
    const items = await BikeModel.find(filter).sort({ brand: 1, cc: 1, modelName: 1, standardPrice: 1 }).lean();
    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
}

async function createBikeModel(req, res, next) {
  try {
    const body = { ...req.body };
    if (typeof body.colors === 'string') {
      body.colors = body.colors
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
    }
    const model = await BikeModel.create(body);
    await logAudit({
      user: req.user,
      action: 'CREATE_BIKE_MODEL',
      entity: 'BikeModel',
      entityId: model._id,
      after: model.toObject(),
    });
    res.status(201).json({ success: true, message: 'เพิ่มรุ่นรถสำเร็จ', data: model });
  } catch (err) {
    next(err);
  }
}

async function updateBikeModel(req, res, next) {
  try {
    const body = { ...req.body };
    if (typeof body.colors === 'string') {
      body.colors = body.colors
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
    }
    const model = await BikeModel.findByIdAndUpdate(req.params.id, body, {
      new: true,
      runValidators: true,
    });
    if (!model) throw createError(404, 'ไม่พบข้อมูลรุ่นรถ');
    await logAudit({
      user: req.user,
      action: 'UPDATE_BIKE_MODEL',
      entity: 'BikeModel',
      entityId: model._id,
      after: model.toObject(),
    });
    res.json({ success: true, message: 'อัปเดตรุ่นรถสำเร็จ', data: model });
  } catch (err) {
    next(err);
  }
}

// --- FINANCE COMPANIES ---
async function listFinanceCompanies(req, res, next) {
  try {
    const items = await FinanceCompany.find().sort({ name: 1 }).lean();
    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
}

async function createFinanceCompany(req, res, next) {
  try {
    const company = await FinanceCompany.create(req.body);
    await logAudit({
      user: req.user,
      action: 'CREATE_FINANCE_COMPANY',
      entity: 'FinanceCompany',
      entityId: company._id,
      after: company.toObject(),
    });
    res.status(201).json({ success: true, message: 'เพิ่มบริษัทไฟแนนซ์สำเร็จ', data: company });
  } catch (err) {
    next(err);
  }
}

async function updateFinanceCompany(req, res, next) {
  try {
    const company = await FinanceCompany.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });
    if (!company) throw createError(404, 'ไม่พบข้อมูลบริษัทไฟแนนซ์');
    await logAudit({
      user: req.user,
      action: 'UPDATE_FINANCE_COMPANY',
      entity: 'FinanceCompany',
      entityId: company._id,
      after: company.toObject(),
    });
    res.json({ success: true, message: 'อัปเดตข้อมูลไฟแนนซ์สำเร็จ', data: company });
  } catch (err) {
    next(err);
  }
}

// --- CUSTOMERS ---
async function listCustomers(req, res, next) {
  try {
    const { search, customerType, page = 1, limit = 50 } = req.query;
    const filter = {};
    if (customerType) filter.customerType = customerType;
    if (search) {
      const rx = new RegExp(String(search).trim(), 'i');
      filter.$or = [{ fullName: rx }, { fullNameEn: rx }, { phone: rx }, { idCardOrTaxId: rx }];
    }
    const skip = (Number(page) - 1) * Number(limit);
    const [items, total] = await Promise.all([
      Customer.find(filter).sort({ createdAt: -1 }).skip(skip).limit(Number(limit)).lean(),
      Customer.countDocuments(filter),
    ]);
    res.json({ success: true, data: items, total, page: Number(page), limit: Number(limit) });
  } catch (err) {
    next(err);
  }
}

async function createCustomer(req, res, next) {
  try {
    const body = { ...req.body };
    delete body.photo; // Preview only on client, never store raw ID card photo
    const customer = await Customer.create(body);
    await logAudit({
      user: req.user,
      action: 'CREATE_CUSTOMER',
      entity: 'Customer',
      entityId: customer._id,
      after: customer.toObject(),
    });
    res.status(201).json({ success: true, message: 'เพิ่มข้อมูลลูกค้าสำเร็จ', data: customer });
  } catch (err) {
    next(err);
  }
}

async function updateCustomer(req, res, next) {
  try {
    const body = { ...req.body };
    delete body.photo;
    const customer = await Customer.findByIdAndUpdate(req.params.id, body, {
      new: true,
      runValidators: true,
    });
    if (!customer) throw createError(404, 'ไม่พบข้อมูลลูกค้า');
    await logAudit({
      user: req.user,
      action: 'UPDATE_CUSTOMER',
      entity: 'Customer',
      entityId: customer._id,
      after: customer.toObject(),
    });
    res.json({ success: true, message: 'อัปเดตข้อมูลลูกค้าสำเร็จ', data: customer });
  } catch (err) {
    next(err);
  }
}

// --- SUPPLIERS ---
async function listSuppliers(req, res, next) {
  try {
    const { category, search } = req.query;
    const filter = {};
    if (category) filter.category = category;
    if (search) {
      const rx = new RegExp(String(search).trim(), 'i');
      filter.$or = [{ name: rx }, { phone: rx }, { taxId: rx }, { contactPerson: rx }];
    }
    const items = await Supplier.find(filter).sort({ name: 1 }).lean();
    res.json({ success: true, data: items });
  } catch (err) {
    next(err);
  }
}

async function createSupplier(req, res, next) {
  try {
    const supplier = await Supplier.create(req.body);
    await logAudit({
      user: req.user,
      action: 'CREATE_SUPPLIER',
      entity: 'Supplier',
      entityId: supplier._id,
      after: supplier.toObject(),
    });
    res.status(201).json({ success: true, message: 'เพิ่มข้อมูลคู่ค้าสำเร็จ', data: supplier });
  } catch (err) {
    next(err);
  }
}

async function updateSupplier(req, res, next) {
  try {
    const supplier = await Supplier.findByIdAndUpdate(req.params.id, req.body, {
      new: true,
      runValidators: true,
    });
    if (!supplier) throw createError(404, 'ไม่พบข้อมูลคู่ค้า');
    await logAudit({
      user: req.user,
      action: 'UPDATE_SUPPLIER',
      entity: 'Supplier',
      entityId: supplier._id,
      after: supplier.toObject(),
    });
    res.json({ success: true, message: 'อัปเดตข้อมูลคู่ค้าสำเร็จ', data: supplier });
  } catch (err) {
    next(err);
  }
}

// --- SHOP SETTINGS ---
async function getSettings(req, res, next) {
  try {
    const profile =
      (await Setting.findOne({ key: 'SHOP_PROFILE' }).lean()) || DEFAULT_SHOP_PROFILE;
    res.json({
      success: true,
      data: {
        shopProfile: profile,
        driveStatus: getDriveStatus(),
      },
    });
  } catch (err) {
    next(err);
  }
}

async function updateSettings(req, res, next) {
  try {
    const {
      shopName,
      branchName,
      taxId,
      phone,
      address,
      agingThresholdDays,
      reservationDefaultDays,
    } = req.body;

    const updated = await Setting.findOneAndUpdate(
      { key: 'SHOP_PROFILE' },
      {
        $set: {
          shopName,
          branchName,
          taxId,
          phone,
          address,
          agingThresholdDays: Number(agingThresholdDays) || 45,
          reservationDefaultDays: Number(reservationDefaultDays) || 7,
        },
      },
      { upsert: true, new: true, runValidators: true }
    );

    await logAudit({
      user: req.user,
      action: 'UPDATE_SETTINGS',
      entity: 'Setting',
      entityId: updated._id,
      after: updated.toObject(),
    });

    res.json({
      success: true,
      message: 'บันทึกการตั้งค่าโชว์รูมเรียบร้อยแล้ว',
      data: { shopProfile: updated, driveStatus: getDriveStatus() },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listUsers,
  createUser,
  updateUser,
  listBikeModels,
  createBikeModel,
  updateBikeModel,
  listFinanceCompanies,
  createFinanceCompany,
  updateFinanceCompany,
  listCustomers,
  createCustomer,
  updateCustomer,
  listSuppliers,
  createSupplier,
  updateSupplier,
  getSettings,
  updateSettings,
};
