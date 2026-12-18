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

// --- USERS / EMPLOYEES (RBAC: employees menu + privilege-escalation guards) ---
const USERNAME_RX = /^[a-z0-9._-]{3,40}$/;

function sanitizeUserRecord(u) {
  const obj = typeof u.toObject === 'function' ? u.toObject() : { ...u };
  delete obj.passwordHash;
  return obj;
}

async function listMechanics(req, res, next) {
  try {
    const staff = await User.find({
      isActive: true,
      role: { $in: ['MECHANIC', 'INSPECTION', 'MANAGEMENT'] },
    })
      .select('fullName role username')
      .sort({ role: 1, fullName: 1 })
      .lean();
    // Put MECHANIC role first
    staff.sort((a, b) => {
      const rank = (r) => (r === 'MECHANIC' ? 0 : r === 'INSPECTION' ? 1 : 2);
      return rank(a.role) - rank(b.role) || a.fullName.localeCompare(b.fullName, 'th');
    });
    res.json({ success: true, data: staff });
  } catch (err) {
    next(err);
  }
}

async function listUsers(req, res, next) {
  try {
    const { search, role, status } = req.query;
    const filter = {};
    if (role) filter.role = role;
    if (status === 'ACTIVE') filter.isActive = true;
    else if (status === 'INACTIVE') filter.isActive = false;

    if (search && String(search).trim()) {
      const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ username: rx }, { fullName: rx }];
    }

    const [users, allUsers] = await Promise.all([
      User.find(filter).select('-passwordHash').sort({ isActive: -1, role: 1, createdAt: 1 }).lean(),
      User.find().select('role isActive').lean(),
    ]);

    const summary = {
      total: allUsers.length,
      active: allUsers.filter((u) => u.isActive).length,
      inactive: allUsers.filter((u) => !u.isActive).length,
      byRole: allUsers.reduce((acc, u) => {
        acc[u.role] = (acc[u.role] || 0) + 1;
        return acc;
      }, {}),
    };

    res.json({ success: true, data: users, total: users.length, summary });
  } catch (err) {
    next(err);
  }
}

async function createUser(req, res, next) {
  try {
    const { username = '', password = '', fullName = '', role, isActive = true } = req.body;

    const cleanUsername = String(username).trim().toLowerCase();
    const cleanFullName = String(fullName).trim();

    if (!USERNAME_RX.test(cleanUsername)) {
      throw createError(
        400,
        'ชื่อผู้ใช้ (Username) ต้องยาว 3–40 ตัวอักษร ใช้ได้เฉพาะ a-z, 0-9 และ . _ - เท่านั้น (ห้ามเว้นวรรค)'
      );
    }
    if (!cleanFullName) {
      throw createError(400, 'กรุณาระบุชื่อ-นามสกุลพนักงาน');
    }
    if (!password || String(password).length < 6) {
      throw createError(400, 'กรุณากำหนดรหัสผ่านอย่างน้อย 6 ตัวอักษร');
    }
    if (req.user.role !== 'MANAGEMENT' && role === 'MANAGEMENT') {
      throw createError(403, 'เฉพาะฝ่ายบริหารเท่านั้นที่สามารถสร้างบัญชีระดับฝ่ายบริหารได้');
    }

    const duplicate = await User.findOne({ username: cleanUsername }).select('_id').lean();
    if (duplicate) {
      throw createError(409, `ชื่อผู้ใช้ "${cleanUsername}" มีอยู่ในระบบแล้ว กรุณาใช้ชื่ออื่น`);
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const user = await User.create({
      username: cleanUsername,
      passwordHash,
      fullName: cleanFullName,
      role,
      isActive: Boolean(isActive),
    });

    await logAudit({
      user: req.user,
      action: 'CREATE_USER',
      entity: 'User',
      entityId: user._id,
      docNo: user.username,
      note: `สร้างบัญชีพนักงานใหม่: ${user.fullName} (@${user.username})`,
      after: {
        username: user.username,
        fullName: user.fullName,
        role: user.role,
        isActive: user.isActive,
      },
    });

    res.status(201).json({
      success: true,
      message: `สร้างบัญชีพนักงาน "${user.fullName}" (@${user.username}) สำเร็จ`,
      data: sanitizeUserRecord(user),
    });
  } catch (err) {
    next(err);
  }
}

async function updateUser(req, res, next) {
  try {
    const { fullName, role, isActive, newPassword } = req.body;

    const user = await User.findById(req.params.id);
    if (!user) throw createError(404, 'ไม่พบบัญชีพนักงาน');

    const isSelf = String(user._id) === String(req.user._id);

    // Privilege escalation & self-lockout guards
    if (req.user.role !== 'MANAGEMENT' && (user.role === 'MANAGEMENT' || role === 'MANAGEMENT')) {
      throw createError(403, 'เฉพาะฝ่ายบริหารเท่านั้นที่สามารถแก้ไขหรือกำหนดสิทธิ์บัญชีฝ่ายบริหารได้');
    }
    if (isSelf && isActive === false) {
      throw createError(400, 'ไม่สามารถระงับบัญชีของตนเองที่กำลังใช้งานอยู่ได้');
    }
    if (isSelf && role !== undefined && role !== user.role) {
      throw createError(400, 'ไม่สามารถเปลี่ยนสิทธิ์ฝ่ายของตนเองได้ เพื่อป้องกันการล็อกตัวเองออกจากระบบ');
    }

    const willDemoteOrDeactivateMgmt =
      user.role === 'MANAGEMENT' &&
      user.isActive &&
      ((isActive !== undefined && Boolean(isActive) === false) ||
        (role !== undefined && role !== 'MANAGEMENT'));

    if (willDemoteOrDeactivateMgmt) {
      const otherActiveMgmt = await User.countDocuments({
        _id: { $ne: user._id },
        role: 'MANAGEMENT',
        isActive: true,
      });
      if (otherActiveMgmt === 0) {
        throw createError(
          400,
          'ไม่สามารถระงับหรือเปลี่ยนฝ่ายบัญชีฝ่ายบริหารคนสุดท้ายที่ยังใช้งานอยู่ได้'
        );
      }
    }

    if (newPassword !== undefined && String(newPassword).length > 0 && String(newPassword).length < 6) {
      throw createError(400, 'รหัสผ่านใหม่ต้องมีความยาวอย่างน้อย 6 ตัวอักษร');
    }

    const before = {
      fullName: user.fullName,
      role: user.role,
      isActive: user.isActive,
    };

    if (fullName !== undefined) {
      const cleanName = String(fullName).trim();
      if (!cleanName) throw createError(400, 'กรุณาระบุชื่อ-นามสกุลพนักงาน');
      user.fullName = cleanName;
    }
    if (role !== undefined) user.role = role;
    if (isActive !== undefined) user.isActive = Boolean(isActive);

    let passwordReset = false;
    if (newPassword !== undefined && String(newPassword).length >= 6) {
      user.passwordHash = await bcrypt.hash(String(newPassword), 10);
      passwordReset = true;
    }

    await user.save();

    await logAudit({
      user: req.user,
      action:
        passwordReset && fullName === undefined && role === undefined && isActive === undefined
          ? 'RESET_USER_PASSWORD'
          : 'UPDATE_USER',
      entity: 'User',
      entityId: user._id,
      docNo: user.username,
      note: passwordReset
        ? `รีเซ็ตรหัสผ่านบัญชีพนักงาน: ${user.fullName} (@${user.username})`
        : `แก้ไขข้อมูลพนักงาน: ${user.fullName} (@${user.username})`,
      before,
      after: {
        fullName: user.fullName,
        role: user.role,
        isActive: user.isActive,
        ...(passwordReset ? { passwordReset: true } : {}),
      },
    });

    res.json({
      success: true,
      message: passwordReset
        ? `รีเซ็ตรหัสผ่านของ "${user.fullName}" สำเร็จ`
        : `อัปเดตข้อมูลพนักงาน "${user.fullName}" สำเร็จ`,
      data: sanitizeUserRecord(user),
    });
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
      const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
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
function normalizeFinancePayload(body = {}) {
  const payload = {};
  if (body.name !== undefined) payload.name = String(body.name || '').trim();
  if (body.contactInfo !== undefined) payload.contactInfo = String(body.contactInfo || '').trim();
  if (body.taxId !== undefined) payload.taxId = String(body.taxId || '').trim();
  if (body.address !== undefined) payload.address = String(body.address || '').trim();
  if (body.isActive !== undefined) payload.isActive = Boolean(body.isActive);

  if (body.rateTables !== undefined) {
    if (!Array.isArray(body.rateTables)) {
      throw createError(400, 'รูปแบบตารางดอกเบี้ยไม่ถูกต้อง');
    }
    const seen = new Set();
    const cleaned = [];
    for (const raw of body.rateTables) {
      const condition = String(raw?.condition || '').toUpperCase();
      if (!['NEW', 'USED'].includes(condition)) {
        throw createError(400, 'ประเภทสภาพรถในตารางดอกเบี้ยต้องเป็น มือ 1 (NEW) หรือ มือ 2 (USED)');
      }
      const termMonths = Number(raw?.termMonths);
      if (!Number.isInteger(termMonths) || termMonths < 1 || termMonths > 120) {
        throw createError(400, 'จำนวนงวดต้องเป็นจำนวนเต็มระหว่าง 1 ถึง 120 เดือน');
      }
      const flatRateMonthly = Number(raw?.flatRateMonthly);
      if (!Number.isFinite(flatRateMonthly) || flatRateMonthly < 0) {
        throw createError(400, `อัตราดอกเบี้ยของ ${termMonths} งวดต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป`);
      }
      const fee = Number(raw?.fee ?? 0);
      if (!Number.isFinite(fee) || fee < 0) {
        throw createError(400, `ค่าธรรมเนียมของ ${termMonths} งวดต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป`);
      }
      const key = `${condition}:${termMonths}`;
      if (seen.has(key)) {
        throw createError(
          400,
          `พบจำนวนงวดซ้ำกันในกลุ่มรถ${condition === 'NEW' ? 'มือ 1' : 'มือ 2'}: ${termMonths} งวด`
        );
      }
      seen.add(key);
      cleaned.push({
        condition,
        termMonths,
        flatRateMonthly: Math.round(flatRateMonthly * 10000) / 10000,
        fee: Math.round(fee * 100) / 100,
      });
    }
    cleaned.sort((a, b) => {
      if (a.condition !== b.condition) return a.condition === 'NEW' ? -1 : 1;
      return a.termMonths - b.termMonths;
    });
    payload.rateTables = cleaned;
  }

  return payload;
}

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
    const payload = normalizeFinancePayload(req.body);
    const company = await FinanceCompany.create(payload);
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
    const before = await FinanceCompany.findById(req.params.id).lean();
    if (!before) throw createError(404, 'ไม่พบข้อมูลบริษัทไฟแนนซ์');
    const payload = normalizeFinancePayload(req.body);
    const company = await FinanceCompany.findByIdAndUpdate(req.params.id, payload, {
      new: true,
      runValidators: true,
    });
    await logAudit({
      user: req.user,
      action: 'UPDATE_FINANCE_COMPANY',
      entity: 'FinanceCompany',
      entityId: company._id,
      before,
      after: company.toObject(),
    });
    res.json({ success: true, message: 'อัปเดตข้อมูลและตารางดอกเบี้ยไฟแนนซ์สำเร็จ', data: company });
  } catch (err) {
    next(err);
  }
}

// --- CUSTOMERS / MEMBERS ---
async function listCustomers(req, res, next) {
  try {
    const { search, customerType, referralSource, page = 1, limit = 50 } = req.query;
    const filter = {};
    if (customerType) filter.customerType = customerType;
    if (referralSource) filter.referralSource = referralSource;
    if (search && String(search).trim()) {
      const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [
        { fullName: rx },
        { fullNameEn: rx },
        { phone: rx },
        { idCardOrTaxId: rx },
        { referralSource: rx },
        { referralNote: rx },
      ];
    }
    const skip = (Number(page) - 1) * Number(limit);
    const [items, total, totalAll, totalCompany] = await Promise.all([
      Customer.find(filter).sort({ createdAt: -1 }).skip(skip).limit(Number(limit)).lean(),
      Customer.countDocuments(filter),
      Customer.countDocuments({}),
      Customer.countDocuments({ customerType: 'COMPANY' }),
    ]);
    res.json({
      success: true,
      data: items,
      total,
      page: Number(page),
      limit: Number(limit),
      summary: {
        total: totalAll,
        individual: Math.max(0, totalAll - totalCompany),
        company: totalCompany,
      },
    });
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
      const rx = new RegExp(String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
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
      ownerParty,
    } = req.body;

    const setPayload = {};
    if (shopName !== undefined) setPayload.shopName = shopName;
    if (branchName !== undefined) setPayload.branchName = branchName;
    if (taxId !== undefined) setPayload.taxId = taxId;
    if (phone !== undefined) setPayload.phone = phone;
    if (address !== undefined) setPayload.address = address;
    if (agingThresholdDays !== undefined) {
      setPayload.agingThresholdDays = Number(agingThresholdDays) || 45;
    }
    if (reservationDefaultDays !== undefined) {
      setPayload.reservationDefaultDays = Number(reservationDefaultDays) || 7;
    }

    if (ownerParty && typeof ownerParty === 'object') {
      const addr = ownerParty.addressDetail && typeof ownerParty.addressDetail === 'object'
        ? ownerParty.addressDetail
        : {};
      const parsedAge =
        ownerParty.age !== undefined &&
        ownerParty.age !== null &&
        ownerParty.age !== '' &&
        !Number.isNaN(Number(ownerParty.age))
          ? Number(ownerParty.age)
          : null;

      setPayload.ownerParty = {
        prefix: String(ownerParty.prefix || '').trim(),
        fullName: String(ownerParty.fullName || '').trim(),
        age: parsedAge,
        nationality: String(ownerParty.nationality || '').trim(),
        idCardNo: String(ownerParty.idCardNo || '').trim(),
        idCardIssuedBy: String(ownerParty.idCardIssuedBy || '').trim(),
        phone: String(ownerParty.phone || '').trim(),
        contractPlace: String(ownerParty.contractPlace || '').trim(),
        addressDetail: {
          houseNo: String(addr.houseNo || '').trim(),
          moo: String(addr.moo || '').trim(),
          soi: String(addr.soi || '').trim(),
          road: String(addr.road || '').trim(),
          subDistrict: String(addr.subDistrict || '').trim(),
          district: String(addr.district || '').trim(),
          province: String(addr.province || '').trim(),
        },
      };
    }

    const setOnInsertPayload = {};
    for (const [k, v] of Object.entries(DEFAULT_SHOP_PROFILE)) {
      if (setPayload[k] === undefined) setOnInsertPayload[k] = v;
    }

    const updateDoc = { $set: setPayload };
    if (Object.keys(setOnInsertPayload).length) {
      updateDoc.$setOnInsert = setOnInsertPayload;
    }

    const updated = await Setting.findOneAndUpdate(
      { key: 'SHOP_PROFILE' },
      updateDoc,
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
      message: ownerParty && shopName === undefined
        ? 'บันทึกข้อมูลผู้ซื้อ-ผู้ขาย (เจ้าของโชว์รูม) เรียบร้อยแล้ว'
        : 'บันทึกการตั้งค่าโชว์รูมเรียบร้อยแล้ว',
      data: { shopProfile: updated, driveStatus: getDriveStatus() },
    });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listMechanics,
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
