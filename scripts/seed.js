require('dotenv').config();
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { connectDB } = require('../src/config/db');
const { DEFAULT_SHOP_PROFILE, ROLE_LIST } = require('../src/config/constants');

const User = require('../src/models/User');
const Setting = require('../src/models/Setting');
const BikeModel = require('../src/models/BikeModel');
const FinanceCompany = require('../src/models/FinanceCompany');
const Supplier = require('../src/models/Supplier');
const Customer = require('../src/models/Customer');
const Product = require('../src/models/Product');
const Vehicle = require('../src/models/Vehicle');
const PurchaseAppraisal = require('../src/models/PurchaseAppraisal');
const VehiclePrep = require('../src/models/VehiclePrep');
const SalesDeal = require('../src/models/SalesDeal');
const ServiceJob = require('../src/models/ServiceJob');
const AccountingDoc = require('../src/models/AccountingDoc');
const StockMovement = require('../src/models/StockMovement');
const AuditLog = require('../src/models/AuditLog');
const { generateDocNo } = require('../src/utils/counter');
const { calculateFinance, calculateVAT } = require('../src/utils/finance');
const RolePermission = require('../src/models/RolePermission');
const { ensureDefaultAccounts } = require('../src/services/ledgerService');
const { DEFAULT_ROLE_MENUS } = require('../src/services/permissionService');
const { ensureDefaultServiceCatalog } = require('../src/controllers/serviceCatalogController');

async function seed() {
  await connectDB();
  console.log('[Seed] เริ่มสร้างข้อมูลเริ่มต้นระบบ BW MOTOR DMS & ERP...');

  // 1. Shop Settings
  await Setting.findOneAndUpdate(
    { key: 'SHOP_PROFILE' },
    { $setOnInsert: { key: 'SHOP_PROFILE', ...DEFAULT_SHOP_PROFILE } },
    { upsert: true, new: true }
  );

  // 1b. Standard 5-Category Chart of Accounts, Role Permissions & Service Catalog (Idempotent)
  await ensureDefaultAccounts();
  await ensureDefaultServiceCatalog();
  for (const role of ROLE_LIST) {
    await RolePermission.updateOne(
      { role },
      { $setOnInsert: { role, menus: DEFAULT_ROLE_MENUS[role] || [] } },
      { upsert: true }
    );
  }

  // 2. Users (7 Roles)
  const passwordHash = await bcrypt.hash('123456', 10);
  const seedUsers = [
    { username: 'admin_mgmt', fullName: 'คุณสมชาย กิตติวัฒน์', role: 'MANAGEMENT' },
    { username: 'purchasing1', fullName: 'คุณกมลชนก ศรีสุวรรณ', role: 'PURCHASING' },
    { username: 'qc1', fullName: 'คุณวิชัย ช่างตรวจ', role: 'INSPECTION' },
    { username: 'stock1', fullName: 'คุณธนกร คลังมั่นคง', role: 'INVENTORY' },
    { username: 'sales1', fullName: 'คุณนภัสสร ขายดีมาก', role: 'SALES' },
    { username: 'acc1', fullName: 'คุณปิยะธิดา บัญชีเป๊ะ', role: 'ACCOUNTING' },
    { username: 'mechanic1', fullName: 'คุณสุรชัย ช่างยนต์', role: 'MECHANIC' },
  ];

  const userMap = {};
  for (const u of seedUsers) {
    let doc = await User.findOne({ username: u.username });
    if (!doc) {
      doc = await User.create({ ...u, passwordHash, isActive: true });
    }
    userMap[u.role] = doc;
  }
  console.log('[Seed] สร้างบัญชีพนักงาน 7 ฝ่ายเรียบร้อย (รหัสผ่าน: 123456)');

  // 3. Bike Models (Honda & Yamaha)
  const seedModels = [
    {
      brand: 'HONDA',
      modelName: 'Wave 125i',
      subModel: 'ล้อแม็ก สตาร์ทมือ',
      modelCode: 'HND-W125I-MAG',
      cc: 125,
      colors: ['แดง-เทา', 'น้ำเงิน-เทา', 'ขาว-แดง', 'ดำ-เทา'],
      standardPrice: 57400,
    },
    {
      brand: 'HONDA',
      modelName: 'PCX 160',
      subModel: 'ABS RoadSync',
      modelCode: 'HND-PCX160-ABS',
      cc: 157,
      colors: ['ขาวมุก', 'ดำด้าน', 'เทาเมทัลลิก', 'แดงสด'],
      standardPrice: 96900,
    },
    {
      brand: 'HONDA',
      modelName: 'Click 160',
      subModel: 'ABS',
      modelCode: 'HND-CLK160-ABS',
      cc: 157,
      colors: ['ดำด้าน', 'ขาวมุก', 'แดง-ดำ'],
      standardPrice: 69900,
    },
    {
      brand: 'HONDA',
      modelName: 'Giorno+',
      subModel: 'ABS',
      modelCode: 'HND-GIO125-ABS',
      cc: 125,
      colors: ['ขาว-ดำ', 'เทา-ดำ', 'ส้ม-ดำ', 'เขียวพาสเทล'],
      standardPrice: 66900,
    },
    {
      brand: 'HONDA',
      modelName: 'ADV 160',
      subModel: 'Standard ABS',
      modelCode: 'HND-ADV160-ABS',
      cc: 157,
      colors: ['แดง-ดำ', 'ดำด้าน', 'เขียวด้าน', 'เทา-ดำ'],
      standardPrice: 99900,
    },
    {
      brand: 'YAMAHA',
      modelName: 'Grand Filano Hybrid',
      subModel: 'Connected ABS',
      modelCode: 'YMH-GF125-ABS',
      cc: 125,
      colors: ['น้ำเงิน-เบาะน้ำตาล', 'ขาวมุก', 'เขียวด้าน', 'เทาด้าน'],
      standardPrice: 69200,
    },
    {
      brand: 'YAMAHA',
      modelName: 'NMAX 155',
      subModel: 'Connected ABS',
      modelCode: 'YMH-NMAX155-ABS',
      cc: 155,
      colors: ['ดำด้าน', 'เทาด้าน', 'น้ำเงิน', 'แดงด้าน'],
      standardPrice: 95000,
    },
    {
      brand: 'YAMAHA',
      modelName: 'Aerox',
      subModel: 'ABS Version',
      modelCode: 'YMH-AEROX155-ABS',
      cc: 155,
      colors: ['น้ำเงิน-ดำ', 'เทา-เหลือง', 'ดำด้าน'],
      standardPrice: 83500,
    },
    {
      brand: 'YAMAHA',
      modelName: 'Finn',
      subModel: 'UBS ล้อแม็ก',
      modelCode: 'YMH-FINN115-UBS',
      cc: 115,
      colors: ['แดง', 'น้ำเงิน', 'เทา', 'ดำ'],
      standardPrice: 48700,
    },
    {
      brand: 'YAMAHA',
      modelName: 'XMAX 300',
      subModel: 'Connected',
      modelCode: 'YMH-XMAX300-CON',
      cc: 292,
      colors: ['ดำด้าน', 'เทาด้าน', 'แดง-ดำ', 'น้ำเงิน'],
      standardPrice: 189900,
    },
  ];

  const modelMap = {};
  for (const m of seedModels) {
    const doc = await BikeModel.findOneAndUpdate(
      { modelCode: m.modelCode },
      { $setOnInsert: m },
      { upsert: true, new: true }
    );
    modelMap[m.modelCode] = doc;
  }
  console.log('[Seed] สร้างข้อมูลรุ่นรถ Honda & Yamaha 10 รุ่นเรียบร้อย');

  // 4. Finance Companies (3 companies with NEW & USED rate tables)
  const seedFinances = [
    {
      name: 'บมจ. กรุงศรี ออโต้ (Krungsri Auto)',
      contactInfo: 'คุณสุรชัย ฝ่ายการตลาด โทร. 02-740-7400 ต่อ 210',
      taxId: '0107537001234',
      address: '87/1 อาคารแคปปิตอล ทาวเวอร์ ถนนวิทยุ แขวงลุมพินี เขตปทุมวัน กรุงเทพฯ 10330',
      rateTables: [
        { condition: 'NEW', termMonths: 12, flatRateMonthly: 1.25, fee: 1500 },
        { condition: 'NEW', termMonths: 24, flatRateMonthly: 1.35, fee: 1500 },
        { condition: 'NEW', termMonths: 36, flatRateMonthly: 1.45, fee: 1500 },
        { condition: 'NEW', termMonths: 48, flatRateMonthly: 1.55, fee: 1500 },
        { condition: 'USED', termMonths: 12, flatRateMonthly: 1.65, fee: 1800 },
        { condition: 'USED', termMonths: 24, flatRateMonthly: 1.75, fee: 1800 },
        { condition: 'USED', termMonths: 36, flatRateMonthly: 1.85, fee: 1800 },
      ],
    },
    {
      name: 'บจก. ที ลีสซิ่ง (T Leasing)',
      contactInfo: 'คุณนารี ฝ่ายสินเชื่อเช่าซื้อ โทร. 02-832-2555',
      taxId: '0105548099876',
      address: '444 ชั้น 8 อาคารเอ็มบีเค ทาวเวอร์ ถนนพญาไท เขตปทุมวัน กรุงเทพฯ 10330',
      rateTables: [
        { condition: 'NEW', termMonths: 12, flatRateMonthly: 1.3, fee: 1200 },
        { condition: 'NEW', termMonths: 24, flatRateMonthly: 1.4, fee: 1200 },
        { condition: 'NEW', termMonths: 36, flatRateMonthly: 1.5, fee: 1200 },
        { condition: 'NEW', termMonths: 48, flatRateMonthly: 1.6, fee: 1200 },
        { condition: 'USED', termMonths: 12, flatRateMonthly: 1.7, fee: 1500 },
        { condition: 'USED', termMonths: 24, flatRateMonthly: 1.8, fee: 1500 },
        { condition: 'USED', termMonths: 36, flatRateMonthly: 1.9, fee: 1500 },
      ],
    },
    {
      name: 'บมจ. ฐิติกร (TK Finance)',
      contactInfo: 'คุณเอกภพ ตัวแทนพื้นที่ โทร. 02-310-7000',
      taxId: '0107546000456',
      address: '69 ถนนรามคำแหง แขวงหัวหมาก เขตบางกะปิ กรุงเทพฯ 10240',
      rateTables: [
        { condition: 'NEW', termMonths: 12, flatRateMonthly: 1.35, fee: 1000 },
        { condition: 'NEW', termMonths: 24, flatRateMonthly: 1.45, fee: 1000 },
        { condition: 'NEW', termMonths: 36, flatRateMonthly: 1.55, fee: 1000 },
        { condition: 'NEW', termMonths: 48, flatRateMonthly: 1.65, fee: 1000 },
        { condition: 'NEW', termMonths: 60, flatRateMonthly: 1.75, fee: 1000 },
        { condition: 'USED', termMonths: 12, flatRateMonthly: 1.75, fee: 1200 },
        { condition: 'USED', termMonths: 24, flatRateMonthly: 1.85, fee: 1200 },
        { condition: 'USED', termMonths: 36, flatRateMonthly: 1.95, fee: 1200 },
      ],
    },
  ];

  const financeMap = [];
  for (const f of seedFinances) {
    const doc = await FinanceCompany.findOneAndUpdate(
      { name: f.name },
      { $setOnInsert: f },
      { upsert: true, new: true }
    );
    financeMap.push(doc);
  }
  console.log('[Seed] สร้างบริษัทไฟแนนซ์ภายนอก 3 แห่งเรียบร้อย');

  // 5. Suppliers
  const seedSuppliers = [
    {
      name: 'บจก. ไทยฮอนด้า ดิสทริบิวชั่น',
      taxId: '0105507001122',
      phone: '02-725-4000',
      address: '410 ถนนฉลองกรุง แขวงลำปลาทิว เขตลาดกระบัง กรุงเทพฯ 10520',
      category: 'BIKE_DEALER',
      contactPerson: 'คุณปรีชา',
    },
    {
      name: 'บจก. ไทยยามาฮ่ามอเตอร์ (ดีลเลอร์ซัพพลาย)',
      taxId: '0105507003344',
      phone: '02-740-8000',
      address: '64 หมู่ 1 ถนนบางนา-ตราด กม.21 ต.ศีรษะจรเข้ใหญ่ อ.บางเสาธง สมุทรปราการ',
      category: 'BIKE_DEALER',
      contactPerson: 'คุณวรรณา',
    },
    {
      name: 'หจก. สยามแต่งซิ่งและอะไหล่ยนต์',
      taxId: '0103559007788',
      phone: '02-621-5566',
      address: '214 ถนนหลวง แขวงบ้านบาตร เขตป้อมปราบศัตรูพ่าย กรุงเทพฯ 10100',
      category: 'PARTS',
      contactPerson: 'เฮียชัย',
    },
    {
      name: 'เต็นท์รถบ้านคุณสมศักดิ์ (รับซื้อ-ตัดรถ)',
      taxId: '3100900123456',
      phone: '081-445-6677',
      address: '55 ถนนลาดพร้าว แขวงจอมพล เขตจตุจักร กรุงเทพฯ 10900',
      category: 'USED_SELLER',
      contactPerson: 'คุณสมศักดิ์',
    },
  ];

  const supplierMap = {};
  for (const s of seedSuppliers) {
    const doc = await Supplier.findOneAndUpdate(
      { name: s.name },
      { $setOnInsert: s },
      { upsert: true, new: true }
    );
    supplierMap[s.category + '_' + s.contactPerson] = doc;
  }

  // 6. Customers
  const seedCustomers = [
    {
      fullName: 'นายณัฐพล วงศ์สุวรรณ',
      idCardOrTaxId: '1100701234561',
      phone: '089-111-2233',
      address: '45/12 ซ.พหลโยธิน 32 แขวงจันทรเกษม เขตจตุจักร กรุงเทพฯ 10900',
      customerType: 'INDIVIDUAL',
    },
    {
      fullName: 'นางสาวพิมพ์ชนก รัตนากร',
      idCardOrTaxId: '1101402345672',
      phone: '092-334-5566',
      address: '99/8 คอนโดลุมพินี ถ.ลาดพร้าว แขวงจอมพล เขตจตุจักร กรุงเทพฯ 10900',
      customerType: 'INDIVIDUAL',
    },
    {
      fullName: 'นายธีรภัทร เจริญสุข',
      idCardOrTaxId: '1102003456783',
      phone: '086-778-9900',
      address: '123 ถ.งามวงศ์วาน ต.บางเขน อ.เมือง นนทบุรี 11000',
      customerType: 'INDIVIDUAL',
    },
    {
      fullName: 'บจก. เอ็กซ์เพรส เดลิเวอรี่ เซอร์วิส',
      idCardOrTaxId: '0105562088991',
      phone: '02-511-2200',
      address: '888 ถ.วิภาวดีรังสิต แขวงจตุจักร เขตจตุจักร กรุงเทพฯ 10900',
      customerType: 'COMPANY',
    },
  ];

  const customers = [];
  for (const c of seedCustomers) {
    const doc = await Customer.findOneAndUpdate(
      { idCardOrTaxId: c.idCardOrTaxId },
      { $setOnInsert: c },
      { upsert: true, new: true }
    );
    customers.push(doc);
  }

  // 7. Products (18 items across ACCESSORY, PART, CARE)
  const seedProducts = [
    // Accessories (ชุดแต่ง)
    {
      sku: 'ACC-YSS-GSPORT',
      partNumber: 'YSS-TG302-365T',
      name: 'โช้คหลังแต่ง YSS G-Sport Sub-Tank (PCX160 / ADV160)',
      category: 'ACCESSORY',
      compatibleModels: ['PCX 160', 'ADV 160'],
      avgCost: 3400,
      sellingPrice: 4950,
      reorderPoint: 3,
      sellableQty: 8,
      claimQty: 0,
      damagedQty: 0,
      unit: 'คู่',
    },
    {
      sku: 'ACC-SHIELD-ADV',
      partNumber: 'H2C-ADV-WSH01',
      name: 'ชิวหน้าทรงสูง Smoke Tourer (ADV 160 / PCX 160)',
      category: 'ACCESSORY',
      compatibleModels: ['ADV 160', 'PCX 160'],
      avgCost: 1100,
      sellingPrice: 1850,
      reorderPoint: 4,
      sellableQty: 10,
      claimQty: 0,
      damagedQty: 0,
      unit: 'ชิ้น',
    },
    {
      sku: 'ACC-EXH-AKRA-SL',
      partNumber: 'EXH-160-SLIP',
      name: 'ท่อแต่ง Slip-On สแตนเลสปลายคาร์บอน มอก.',
      category: 'ACCESSORY',
      compatibleModels: ['PCX 160', 'NMAX 155', 'ADV 160'],
      avgCost: 4200,
      sellingPrice: 6500,
      reorderPoint: 2,
      sellableQty: 5,
      claimQty: 0,
      damagedQty: 0,
      unit: 'ใบ',
    },
    {
      sku: 'ACC-MIRROR-CNC',
      partNumber: 'MIR-CNC-BLK01',
      name: 'กระจกมองหลังปลายแฮนด์ CNC สีดำด้าน',
      category: 'ACCESSORY',
      compatibleModels: ['Giorno+', 'Grand Filano Hybrid', 'PCX 160', 'NMAX 155'],
      avgCost: 480,
      sellingPrice: 890,
      reorderPoint: 5,
      sellableQty: 14,
      claimQty: 0,
      damagedQty: 1,
      unit: 'คู่',
    },
    {
      sku: 'ACC-CRASHBAR-ADV',
      partNumber: 'CB-ADV160-PRO',
      name: 'แคชบาร์กันล้มรอบคันเหล็กหนา Powder Coat (ADV 160)',
      category: 'ACCESSORY',
      compatibleModels: ['ADV 160'],
      avgCost: 1800,
      sellingPrice: 2900,
      reorderPoint: 3,
      sellableQty: 6,
      claimQty: 0,
      damagedQty: 0,
      unit: 'ชุด',
    },
    {
      sku: 'ACC-TOPBOX-45L',
      partNumber: 'SHAD-SH45-ALU',
      name: 'กล่องท้ายเบาะอลูมิเนียม 45 ลิตร พร้อมแร็คตรงรุ่น',
      category: 'ACCESSORY',
      compatibleModels: ['PCX 160', 'ADV 160', 'NMAX 155', 'XMAX 300'],
      avgCost: 2600,
      sellingPrice: 4200,
      reorderPoint: 3,
      sellableQty: 2, // Low stock alert!
      claimQty: 0,
      damagedQty: 0,
      unit: 'ชุด',
    },
    {
      sku: 'ACC-GRIP-RCB',
      partNumber: 'RCB-HG66-BLK',
      name: 'ปลอกแฮนด์แต่ง RCB รุ่น HG66 พร้อมตุ้มปลายแฮนด์',
      category: 'ACCESSORY',
      compatibleModels: ['ทุกรุ่น'],
      avgCost: 240,
      sellingPrice: 450,
      reorderPoint: 6,
      sellableQty: 18,
      claimQty: 0,
      damagedQty: 0,
      unit: 'คู่',
    },
    // Parts (อะไหล่ทั่วไป)
    {
      sku: 'PRT-BRK-HND160',
      partNumber: '06455-K1Z-J11',
      name: 'ผ้าเบรกหน้าแท้ Honda (PCX 160 / Click 160 / ADV 160)',
      category: 'PART',
      compatibleModels: ['PCX 160', 'Click 160', 'ADV 160'],
      avgCost: 210,
      sellingPrice: 380,
      reorderPoint: 10,
      sellableQty: 24,
      claimQty: 1,
      damagedQty: 0,
      unit: 'ชุด',
    },
    {
      sku: 'PRT-BELT-YMH155',
      partNumber: 'B6H-E7641-00',
      name: 'สายพานขับเคลื่อนแท้ Yamaha (NMAX 155 / Aerox)',
      category: 'PART',
      compatibleModels: ['NMAX 155', 'Aerox'],
      avgCost: 420,
      sellingPrice: 690,
      reorderPoint: 8,
      sellableQty: 12,
      claimQty: 0,
      damagedQty: 0,
      unit: 'เส้น',
    },
    {
      sku: 'PRT-AIRF-GF125',
      partNumber: 'B8B-E4450-00',
      name: 'ไส้กรองอากาศแท้ Yamaha Grand Filano Hybrid',
      category: 'PART',
      compatibleModels: ['Grand Filano Hybrid'],
      avgCost: 135,
      sellingPrice: 240,
      reorderPoint: 8,
      sellableQty: 15,
      claimQty: 0,
      damagedQty: 0,
      unit: 'ชิ้น',
    },
    {
      sku: 'PRT-BATT-YTZ6V',
      partNumber: 'GS-YTZ6V-MF',
      name: 'แบตเตอรี่แห้ง GS YTZ6V 12V 5Ah (สำหรับรถหัวฉีด)',
      category: 'PART',
      compatibleModels: ['Wave 125i', 'Click 160', 'PCX 160', 'Grand Filano Hybrid'],
      avgCost: 460,
      sellingPrice: 750,
      reorderPoint: 6,
      sellableQty: 4, // Low stock alert!
      claimQty: 2,
      damagedQty: 0,
      unit: 'ลูก',
    },
    {
      sku: 'PRT-TIRE-110-70',
      partNumber: 'IRC-SCT006-110',
      name: 'ยางนอก Tubeless IRC 110/70-14 (หน้า PCX/ADV)',
      category: 'PART',
      compatibleModels: ['PCX 160', 'ADV 160'],
      avgCost: 780,
      sellingPrice: 1250,
      reorderPoint: 4,
      sellableQty: 9,
      claimQty: 0,
      damagedQty: 0,
      unit: 'เส้น',
    },
    {
      sku: 'PRT-SPARK-NGK',
      partNumber: 'NGK-LMAR8L-9',
      name: 'หัวเทียน NGK แท้ศูนย์ (รถออโตเมติก 125-160cc)',
      category: 'PART',
      compatibleModels: ['PCX 160', 'Click 160', 'Giorno+', 'NMAX 155'],
      avgCost: 95,
      sellingPrice: 180,
      reorderPoint: 15,
      sellableQty: 32,
      claimQty: 0,
      damagedQty: 0,
      unit: 'หัว',
    },
    {
      sku: 'PRT-CHAIN-W125',
      partNumber: 'DID-428H-106L',
      name: 'ชุดโซ่-สเตอร์แท้ DID 428H (Wave 125i / Finn)',
      category: 'PART',
      compatibleModels: ['Wave 125i', 'Finn'],
      avgCost: 350,
      sellingPrice: 590,
      reorderPoint: 6,
      sellableQty: 11,
      claimQty: 0,
      damagedQty: 0,
      unit: 'ชุด',
    },
    // Care (ผลิตภัณฑ์ดูแลรถ)
    {
      sku: 'CAR-OIL-HND-AT',
      partNumber: 'PRO-HND-10W30-08',
      name: 'น้ำมันเครื่องสังเคราะห์แท้ Honda Protech Gold 4AT 0.8L',
      category: 'CARE',
      compatibleModels: ['PCX 160', 'Click 160', 'Giorno+', 'ADV 160'],
      avgCost: 135,
      sellingPrice: 225,
      reorderPoint: 20,
      sellableQty: 48,
      claimQty: 0,
      damagedQty: 0,
      unit: 'ขวด',
    },
    {
      sku: 'CAR-OIL-YMH-BL',
      partNumber: 'YAMALUBE-BLUE-08',
      name: 'น้ำมันเครื่อง Yamalube Blue Core 10W-40 0.8L',
      category: 'CARE',
      compatibleModels: ['Grand Filano Hybrid', 'NMAX 155', 'Aerox'],
      avgCost: 125,
      sellingPrice: 210,
      reorderPoint: 20,
      sellableQty: 40,
      claimQty: 0,
      damagedQty: 0,
      unit: 'ขวด',
    },
    {
      sku: 'CAR-CHAIN-LUBE',
      partNumber: 'MOTUL-C2-400',
      name: 'สเปรย์หล่อลื่นโซ่ Motul C2 Chain Lube Road 400ml',
      category: 'CARE',
      compatibleModels: ['ทุกรุ่น'],
      avgCost: 290,
      sellingPrice: 450,
      reorderPoint: 6,
      sellableQty: 14,
      claimQty: 0,
      damagedQty: 0,
      unit: 'กระป๋อง',
    },
    {
      sku: 'CAR-WASH-WAX',
      partNumber: 'BW-SHAMPOO-1L',
      name: 'น้ำยาล้างรถผสมแวกซ์เคลือบเงา BW Ceramic Wash 1L',
      category: 'CARE',
      compatibleModels: ['ทุกรุ่น'],
      avgCost: 110,
      sellingPrice: 250,
      reorderPoint: 10,
      sellableQty: 22,
      claimQty: 0,
      damagedQty: 0,
      unit: 'ขวด',
    },
  ];

  const productMap = {};
  for (const p of seedProducts) {
    const doc = await Product.findOneAndUpdate(
      { sku: p.sku },
      { $setOnInsert: p },
      { upsert: true, new: true }
    );
    productMap[p.sku] = doc;
  }
  console.log('[Seed] สร้างสินค้า อะไหล่ ชุดแต่ง และผลิตภัณฑ์ดูแลรถ 18 รายการเรียบร้อย');

  // Check if sample transactional records already exist (keep idempotent!)
  const existingVehicles = await Vehicle.countDocuments();
  if (existingVehicles > 0) {
    console.log('[Seed] พบข้อมูลรถและรายการธุรกรรมตัวอย่างอยู่แล้ว ข้ามการสร้างซ้ำ (Idempotent)');
    await mongoose.disconnect();
    return;
  }

  const hondaDealer = supplierMap['BIKE_DEALER_คุณปรีชา'];
  const yamahaDealer = supplierMap['BIKE_DEALER_คุณวรรณา'];
  const partsSupplier = supplierMap['PARTS_เฮียชัย'];
  const usedSeller = supplierMap['USED_SELLER_คุณสมศักดิ์'];

  const now = new Date();
  const daysAgo = (d) => new Date(now.getTime() - d * 86400000);
  const daysLater = (d) => new Date(now.getTime() + d * 86400000);

  // 8. Sample Doc 1: Approved New Bike PO (Honda PCX 160 + ADV 160)
  const poHondaNo = await generateDocNo('PON');
  const poHonda = await PurchaseAppraisal.create({
    docNo: poHondaNo,
    docType: 'NEW_BIKE_PO',
    supplierId: hondaDealer._id,
    items: [
      {
        bikeModelId: modelMap['HND-PCX160-ABS']._id,
        brand: 'HONDA',
        modelSnapshot: 'PCX 160 ABS RoadSync',
        color: 'ขาวมุก',
        name: 'Honda PCX 160 ABS RoadSync (ขาวมุก)',
        qty: 1,
        receivedQty: 1,
        unitCost: 84500,
        totalCost: 84500,
      },
      {
        bikeModelId: modelMap['HND-ADV160-ABS']._id,
        brand: 'HONDA',
        modelSnapshot: 'ADV 160 Standard ABS',
        color: 'แดง-ดำ',
        name: 'Honda ADV 160 Standard ABS (แดง-ดำ)',
        qty: 1,
        receivedQty: 1,
        unitCost: 87000,
        totalCost: 87000,
      },
    ],
    totalAmount: 171500,
    approvalStatus: 'APPROVED',
    approvedBy: userMap.MANAGEMENT._id,
    approvedAt: daysAgo(14),
    receivedStatus: 'RECEIVED',
    createdBy: userMap.PURCHASING._id,
  });

  // Approved New Bike PO (Yamaha NMAX 155)
  const poYamahaNo = await generateDocNo('PON');
  const poYamaha = await PurchaseAppraisal.create({
    docNo: poYamahaNo,
    docType: 'NEW_BIKE_PO',
    supplierId: yamahaDealer._id,
    items: [
      {
        bikeModelId: modelMap['YMH-NMAX155-ABS']._id,
        brand: 'YAMAHA',
        modelSnapshot: 'NMAX 155 Connected ABS',
        color: 'ดำด้าน',
        name: 'Yamaha NMAX 155 Connected ABS (ดำด้าน)',
        qty: 1,
        receivedQty: 1,
        unitCost: 82000,
        totalCost: 82000,
      },
    ],
    totalAmount: 82000,
    approvalStatus: 'APPROVED',
    approvedBy: userMap.MANAGEMENT._id,
    approvedAt: daysAgo(10),
    receivedStatus: 'RECEIVED',
    createdBy: userMap.PURCHASING._id,
  });

  // Approved Used Bike Appraisal #1 (Wave 125i — Aging > 45 days!)
  const aprWaveNo = await generateDocNo('APR');
  const aprWave = await PurchaseAppraisal.create({
    docNo: aprWaveNo,
    docType: 'USED_APPRAISAL',
    supplierId: usedSeller._id,
    sellerInfo: {
      name: 'นายมานะ ทองดี',
      phone: '081-222-3344',
      idCard: '3100100112233',
      address: 'กรุงเทพมหานคร',
    },
    vehicleInfo: {
      vin: 'MLHJA2105N5012345',
      engineNo: 'JA21E-0012345',
      brand: 'HONDA',
      modelId: modelMap['HND-W125I-MAG']._id,
      modelName: 'Wave 125i',
      subModel: 'ล้อแม็ก สตาร์ทมือ',
      color: 'แดง-เทา',
      year: 2023,
      mileage: 14500,
      licensePlate: '4ขก 8821 กทม',
      expectedSellingPrice: 44900,
    },
    inspectionChecklist: [
      { category: 'เครื่องยนต์', item: 'เสียงเครื่องยนต์และกำลังอัด', status: 'OK', note: 'เดินเรียบ', estimatedCost: 0 },
      { category: 'ช่วงล่าง', item: 'โซ่-สเตอร์ และยางหน้าหลัง', status: 'REPLACE', note: 'เปลี่ยนชุดโซ่-สเตอร์', estimatedCost: 600 },
      { category: 'ตัวถัง', item: 'ชุดสีรอบคัน', status: 'OK', note: 'มีรอยขนแมวเล็กน้อย ขัดสีได้', estimatedCost: 300 },
    ],
    inspectionCompleted: true,
    inspectedBy: userMap.INSPECTION._id,
    inspectedAt: daysAgo(55),
    estimatedReconCost: 900,
    marketComparePrice: 45500,
    requestedBuyPrice: 35000,
    maxBuyPrice: 36500,
    totalAmount: 35000,
    approvalStatus: 'APPROVED',
    approvedBy: userMap.MANAGEMENT._id,
    approvedAt: daysAgo(54),
    receivedStatus: 'RECEIVED',
    createdBy: userMap.PURCHASING._id,
  });

  // Approved Used Bike Appraisal #2 (Grand Filano — IN_PREP)
  const aprFilanoNo = await generateDocNo('APR');
  const aprFilano = await PurchaseAppraisal.create({
    docNo: aprFilanoNo,
    docType: 'USED_APPRAISAL',
    supplierId: usedSeller._id,
    sellerInfo: {
      name: 'นางสาวกานดา สดใส',
      phone: '084-556-7788',
      idCard: '1100800556677',
      address: 'นนทบุรี',
    },
    vehicleInfo: {
      vin: 'MLEBB8102P5098765',
      engineNo: 'E31XE-0098765',
      brand: 'YAMAHA',
      modelId: modelMap['YMH-GF125-ABS']._id,
      modelName: 'Grand Filano Hybrid',
      subModel: 'Connected ABS',
      color: 'เขียวด้าน',
      year: 2024,
      mileage: 8200,
      licensePlate: '6ขค 4512 กทม',
      expectedSellingPrice: 54900,
    },
    inspectionChecklist: [
      { category: 'เครื่องยนต์', item: 'ระบบ Hybrid & สตาร์ทมือ', status: 'OK', note: 'ปกติ', estimatedCost: 0 },
      { category: 'ระบบไฟ', item: 'แบตเตอรี่และไฟหน้า LED', status: 'REPLACE', note: 'แบตเริ่มอ่อน ควรเปลี่ยนใหม่', estimatedCost: 500 },
      { category: 'บำรุงรักษา', item: 'กรองอากาศ + น้ำมันเครื่อง', status: 'REPLACE', note: 'เช็กระยะ 8,000 กม.', estimatedCost: 400 },
    ],
    inspectionCompleted: true,
    inspectedBy: userMap.INSPECTION._id,
    inspectedAt: daysAgo(4),
    estimatedReconCost: 900,
    marketComparePrice: 55000,
    requestedBuyPrice: 44000,
    maxBuyPrice: 45000,
    totalAmount: 44000,
    approvalStatus: 'APPROVED',
    approvedBy: userMap.MANAGEMENT._id,
    approvedAt: daysAgo(3),
    receivedStatus: 'RECEIVED',
    createdBy: userMap.PURCHASING._id,
  });

  // Approved Used Bike Appraisal #3 (XMAX 300 — FINANCE_PENDING with Discount Pending)
  const aprXmaxNo = await generateDocNo('APR');
  const aprXmax = await PurchaseAppraisal.create({
    docNo: aprXmaxNo,
    docType: 'USED_APPRAISAL',
    supplierId: usedSeller._id,
    sellerInfo: {
      name: 'นายปิติ พลังแรง',
      phone: '089-777-1122',
      idCard: '1100200998877',
      address: 'กรุงเทพฯ',
    },
    vehicleInfo: {
      vin: 'MLESG7008P5033445',
      engineNo: 'G3P1E-0033445',
      brand: 'YAMAHA',
      modelId: modelMap['YMH-XMAX300-CON']._id,
      modelName: 'XMAX 300',
      subModel: 'Connected',
      color: 'เทาด้าน',
      year: 2024,
      mileage: 6400,
      licensePlate: '7ขจ 3009 กทม',
      expectedSellingPrice: 159000,
    },
    inspectionChecklist: [
      { category: 'เครื่องยนต์', item: 'เครื่องยนต์ 300cc และสายพาน', status: 'OK', note: 'สภาพสวยมาก', estimatedCost: 0 },
      { category: 'ตัวถัง', item: 'เฟรมและชุดสี', status: 'OK', note: 'ไม่เคยล้ม', estimatedCost: 0 },
    ],
    inspectionCompleted: true,
    inspectedBy: userMap.INSPECTION._id,
    inspectedAt: daysAgo(20),
    estimatedReconCost: 500,
    marketComparePrice: 162000,
    requestedBuyPrice: 135000,
    maxBuyPrice: 138000,
    totalAmount: 135000,
    approvalStatus: 'APPROVED',
    approvedBy: userMap.MANAGEMENT._id,
    approvedAt: daysAgo(19),
    receivedStatus: 'RECEIVED',
    createdBy: userMap.PURCHASING._id,
  });

  // Pending Used Bike Appraisal #4 (Giorno+ — waiting in Management Approval Center!)
  const aprPendingNo = await generateDocNo('APR');
  await PurchaseAppraisal.create({
    docNo: aprPendingNo,
    docType: 'USED_APPRAISAL',
    supplierId: usedSeller._id,
    sellerInfo: {
      name: 'นายเอกชัย ล้ำเลิศ',
      phone: '095-667-8899',
      idCard: '1100900445566',
      address: 'ปทุมธานี',
    },
    isTradeIn: true,
    vehicleInfo: {
      vin: 'MLHJK1409R5077881',
      engineNo: 'JK14E-0077881',
      brand: 'HONDA',
      modelId: modelMap['HND-GIO125-ABS']._id,
      modelName: 'Giorno+',
      subModel: 'ABS',
      color: 'ขาว-ดำ',
      year: 2025,
      mileage: 3200,
      licensePlate: '8ขฉ 1255 กทม',
      expectedSellingPrice: 57900,
    },
    inspectionChecklist: [
      { category: 'เครื่องยนต์', item: 'เครื่องยนต์ eSP+ 125cc', status: 'OK', note: 'สภาพใหม่มาก', estimatedCost: 0 },
      { category: 'ตัวถัง', item: 'ชุดสีและเบาะ', status: 'REPAIR', note: 'มีรอยถลอกบังโคลนหน้าเล็กน้อย', estimatedCost: 800 },
      { category: 'เอกสาร', item: 'เล่มเขียวและชุดโอนลอย', status: 'OK', note: 'ครบพร้อมโอน', estimatedCost: 0 },
    ],
    inspectionCompleted: true,
    inspectedBy: userMap.INSPECTION._id,
    inspectedAt: daysAgo(1),
    estimatedReconCost: 800,
    marketComparePrice: 58000,
    requestedBuyPrice: 47500,
    maxBuyPrice: 49000,
    totalAmount: 47500,
    approvalStatus: 'PENDING',
    receivedStatus: 'NOT_RECEIVED',
    note: 'ลูกค้านำมาตีเทิร์นเพื่อออก PCX 160 คันใหม่',
    createdBy: userMap.PURCHASING._id,
  });

  // Approved Parts PO waiting to be received by Inventory (so Inventory can test Receive PO!)
  const poPartsNo = await generateDocNo('POP');
  await PurchaseAppraisal.create({
    docNo: poPartsNo,
    docType: 'PARTS_PO',
    supplierId: partsSupplier._id,
    items: [
      {
        productId: productMap['ACC-TOPBOX-45L']._id,
        sku: 'ACC-TOPBOX-45L',
        name: productMap['ACC-TOPBOX-45L'].name,
        qty: 5,
        receivedQty: 0,
        unitCost: 2600,
        totalCost: 13000,
      },
      {
        productId: productMap['PRT-BATT-YTZ6V']._id,
        sku: 'PRT-BATT-YTZ6V',
        name: productMap['PRT-BATT-YTZ6V'].name,
        qty: 10,
        receivedQty: 0,
        unitCost: 460,
        totalCost: 4600,
      },
    ],
    totalAmount: 17600,
    approvalStatus: 'APPROVED',
    approvedBy: userMap.MANAGEMENT._id,
    approvedAt: daysAgo(1),
    receivedStatus: 'NOT_RECEIVED',
    note: 'สั่งเติมสต็อกสินค้าใกล้หมด (กล่องท้ายเบาะ + แบตเตอรี่)',
    createdBy: userMap.PURCHASING._id,
  });

  // 9. Vehicles (6 vehicles in diverse states)
  const vPcx = await Vehicle.create({
    vin: 'MLHKF4701S5100001',
    engineNo: 'KF47E-1100001',
    brand: 'HONDA',
    modelId: modelMap['HND-PCX160-ABS']._id,
    modelSnapshot: { modelName: 'PCX 160', subModel: 'ABS RoadSync', modelCode: 'HND-PCX160-ABS', cc: 157 },
    color: 'ขาวมุก',
    year: 2026,
    condition: 'NEW',
    mileage: 4,
    status: 'READY_FOR_SALE',
    sourceAppraisalId: poHonda._id,
    receivedAt: daysAgo(12),
    docsTracking: {
      registrationStatus: 'PENDING_DOC',
      greenBookLocation: 'IN_SAFE',
      note: 'ชุดจดทะเบียนศูนย์พร้อมยื่นหลังขาย',
    },
    costSummary: { purchaseCost: 84500, reconPartsCost: 0, reconLaborCost: 0, accessoryCost: 0, otherCost: 0 },
    sellingPrice: 96900,
  });

  const vNmax = await Vehicle.create({
    vin: 'MLESG6604S5200002',
    engineNo: 'G3N6E-2200002',
    brand: 'YAMAHA',
    modelId: modelMap['YMH-NMAX155-ABS']._id,
    modelSnapshot: { modelName: 'NMAX 155', subModel: 'Connected ABS', modelCode: 'YMH-NMAX155-ABS', cc: 155 },
    color: 'ดำด้าน',
    year: 2026,
    condition: 'NEW',
    mileage: 3,
    status: 'READY_FOR_SALE',
    sourceAppraisalId: poYamaha._id,
    receivedAt: daysAgo(8),
    docsTracking: {
      registrationStatus: 'PENDING_DOC',
      greenBookLocation: 'IN_SAFE',
    },
    costSummary: { purchaseCost: 82000, reconPartsCost: 0, reconLaborCost: 0, accessoryCost: 0, otherCost: 0 },
    sellingPrice: 95000,
  });

  const vWave = await Vehicle.create({
    vin: 'MLHJA2105N5012345',
    engineNo: 'JA21E-0012345',
    brand: 'HONDA',
    modelId: modelMap['HND-W125I-MAG']._id,
    modelSnapshot: { modelName: 'Wave 125i', subModel: 'ล้อแม็ก สตาร์ทมือ', modelCode: 'HND-W125I-MAG', cc: 125 },
    color: 'แดง-เทา',
    year: 2023,
    condition: 'USED',
    mileage: 14500,
    licensePlate: '4ขก 8821 กทม',
    status: 'READY_FOR_SALE',
    sourceAppraisalId: aprWave._id,
    receivedAt: daysAgo(52), // Aging > 45 days!
    docsTracking: {
      registrationStatus: 'REGISTERED',
      greenBookLocation: 'IN_SAFE',
      prbExpiry: daysLater(180),
      note: 'เล่มเขียวตัวจริงอยู่ในตู้เซฟโชว์รูม พร้อมชุดโอน',
    },
    costSummary: { purchaseCost: 35000, reconPartsCost: 350, reconLaborCost: 300, accessoryCost: 0, otherCost: 0 },
    sellingPrice: 44900,
  });
  aprWave.linkedVehicleId = vWave._id;
  await aprWave.save();

  const vFilano = await Vehicle.create({
    vin: 'MLEBB8102P5098765',
    engineNo: 'E31XE-0098765',
    brand: 'YAMAHA',
    modelId: modelMap['YMH-GF125-ABS']._id,
    modelSnapshot: { modelName: 'Grand Filano Hybrid', subModel: 'Connected ABS', modelCode: 'YMH-GF125-ABS', cc: 125 },
    color: 'เขียวด้าน',
    year: 2024,
    condition: 'USED',
    mileage: 8200,
    licensePlate: '6ขค 4512 กทม',
    status: 'IN_PREP',
    sourceAppraisalId: aprFilano._id,
    receivedAt: daysAgo(3),
    docsTracking: {
      registrationStatus: 'REGISTERED',
      greenBookLocation: 'IN_SAFE',
      prbExpiry: daysLater(240),
    },
    costSummary: { purchaseCost: 44000, reconPartsCost: 135, reconLaborCost: 0, accessoryCost: 0, otherCost: 0 },
    sellingPrice: 54900,
  });
  aprFilano.linkedVehicleId = vFilano._id;
  await aprFilano.save();

  const vAdv = await Vehicle.create({
    vin: 'MLHKF5309S5100008',
    engineNo: 'KF53E-1100008',
    brand: 'HONDA',
    modelId: modelMap['HND-ADV160-ABS']._id,
    modelSnapshot: { modelName: 'ADV 160', subModel: 'Standard ABS', modelCode: 'HND-ADV160-ABS', cc: 157 },
    color: 'แดง-ดำ',
    year: 2026,
    condition: 'NEW',
    mileage: 5,
    status: 'READY_FOR_DELIVERY',
    sourceAppraisalId: poHonda._id,
    receivedAt: daysAgo(12),
    docsTracking: {
      registrationStatus: 'AT_DLT',
      greenBookLocation: 'AT_DLT',
      prbExpiry: daysLater(365),
      theftInsuranceExpiry: daysLater(365),
      note: 'ยื่นจดทะเบียนป้ายแดง-ป้ายขาวแล้ว + พ.ร.บ. และประกันรถหาย 1 ปี',
    },
    costSummary: { purchaseCost: 87000, reconPartsCost: 0, reconLaborCost: 0, accessoryCost: 0, otherCost: 0 },
    sellingPrice: 99900,
  });

  const vXmax = await Vehicle.create({
    vin: 'MLESG7008P5033445',
    engineNo: 'G3P1E-0033445',
    brand: 'YAMAHA',
    modelId: modelMap['YMH-XMAX300-CON']._id,
    modelSnapshot: { modelName: 'XMAX 300', subModel: 'Connected', modelCode: 'YMH-XMAX300-CON', cc: 292 },
    color: 'เทาด้าน',
    year: 2024,
    condition: 'USED',
    mileage: 6400,
    licensePlate: '7ขจ 3009 กทม',
    status: 'FINANCE_PENDING',
    sourceAppraisalId: aprXmax._id,
    receivedAt: daysAgo(18),
    docsTracking: {
      registrationStatus: 'REGISTERED',
      greenBookLocation: 'IN_SAFE',
      prbExpiry: daysLater(200),
    },
    costSummary: { purchaseCost: 135000, reconPartsCost: 0, reconLaborCost: 500, accessoryCost: 0, otherCost: 0 },
    sellingPrice: 159000,
  });
  aprXmax.linkedVehicleId = vXmax._id;
  await aprXmax.save();

  // 10. Vehicle Preps (Doc 2)
  await VehiclePrep.create({
    docNo: await generateDocNo('PRP'),
    vehicleId: vPcx._id,
    prepType: 'NEW_PDI',
    checklistItems: [
      { item: 'ตรวจเช็กเลขตัวถังและเลขเครื่องตรงใบคุม', checked: true },
      { item: 'ตรวจสภาพสีภายนอกรอบคัน ไม่มีรอยขีดข่วน', checked: true },
      { item: 'เติมประจุแบตเตอรี่และตรวจระบบไฟ Smart Key', checked: true },
      { item: 'ตรวจลมยาง ระบบเบรก ABS และทดสอบสตาร์ท', checked: true },
    ],
    qcStatus: 'QC_PASSED',
    qcNote: 'ผ่าน PDI ครบทุกจุด พร้อมตั้งโชว์ขาย',
    inspectedBy: userMap.INSPECTION._id,
    qcPassedAt: daysAgo(11),
    createdBy: userMap.INVENTORY._id,
  });

  await VehiclePrep.create({
    docNo: await generateDocNo('PRP'),
    vehicleId: vNmax._id,
    prepType: 'NEW_PDI',
    checklistItems: [
      { item: 'ตรวจเช็กเลขตัวถังและเลขเครื่องตรงใบคุม', checked: true },
      { item: 'ตรวจระบบ Y-Connect และไฟหน้า-ไฟท้าย', checked: true },
      { item: 'ตรวจระบบเบรก ABS และลมยางมาตรฐาน', checked: true },
    ],
    qcStatus: 'QC_PASSED',
    qcNote: 'ผ่าน PDI เรียบร้อย',
    inspectedBy: userMap.INSPECTION._id,
    qcPassedAt: daysAgo(7),
    createdBy: userMap.INVENTORY._id,
  });

  await VehiclePrep.create({
    docNo: await generateDocNo('PRP'),
    vehicleId: vWave._id,
    prepType: 'USED_RECON',
    checklistItems: [
      { item: 'เปลี่ยนชุดโซ่-สเตอร์ใหม่', checked: true },
      { item: 'ขัดสีและเคลือบเงาชุดสี', checked: true },
      { item: 'ทดสอบขับขี่ระบบเกียร์และเบรก', checked: true },
    ],
    issuedParts: [
      {
        productId: productMap['PRT-CHAIN-W125']._id,
        sku: 'PRT-CHAIN-W125',
        name: productMap['PRT-CHAIN-W125'].name,
        qty: 1,
        unitCost: 350,
        totalCost: 350,
        issuedBy: userMap.INVENTORY._id,
        issuedAt: daysAgo(50),
      },
    ],
    externalLaborCost: 300,
    externalLaborNote: 'ค่าขัดสีเคลือบเงาภายนอก',
    qcStatus: 'QC_PASSED',
    qcNote: 'ปรับสภาพเรียบร้อยพร้อมจำหน่าย',
    inspectedBy: userMap.INSPECTION._id,
    qcPassedAt: daysAgo(49),
    createdBy: userMap.INVENTORY._id,
  });

  await VehiclePrep.create({
    docNo: await generateDocNo('PRP'),
    vehicleId: vFilano._id,
    prepType: 'USED_RECON',
    checklistItems: [
      { item: 'เปลี่ยนไส้กรองอากาศแท้', checked: true },
      { item: 'เปลี่ยนแบตเตอรี่ GS YTZ6V (รอฝ่ายสต็อกเบิก)', checked: false },
      { item: 'เปลี่ยนน้ำมันเครื่อง Yamalube และตรวจเช็กระบบ Hybrid', checked: false },
      { item: 'ล้างทำความสะอาดและตรวจ QC ก่อนขึ้นขาย', checked: false },
    ],
    issuedParts: [
      {
        productId: productMap['PRT-AIRF-GF125']._id,
        sku: 'PRT-AIRF-GF125',
        name: productMap['PRT-AIRF-GF125'].name,
        qty: 1,
        unitCost: 135,
        totalCost: 135,
        issuedBy: userMap.INVENTORY._id,
        issuedAt: daysAgo(2),
      },
    ],
    qcStatus: 'IN_PROGRESS',
    qcNote: 'กำลังรอเบิกแบตเตอรี่และน้ำมันเครื่อง',
    createdBy: userMap.INVENTORY._id,
  });

  await VehiclePrep.create({
    docNo: await generateDocNo('PRP'),
    vehicleId: vAdv._id,
    prepType: 'NEW_PDI',
    checklistItems: [
      { item: 'ตรวจเช็ก PDI รถใหม่ Honda ADV 160', checked: true },
      { item: 'ทดสอบระบบ ABS และ Smart Key 2 ชุด', checked: true },
    ],
    qcStatus: 'QC_PASSED',
    qcNote: 'ผ่าน PDI',
    inspectedBy: userMap.INSPECTION._id,
    qcPassedAt: daysAgo(11),
    createdBy: userMap.INVENTORY._id,
  });

  await VehiclePrep.create({
    docNo: await generateDocNo('PRP'),
    vehicleId: vXmax._id,
    prepType: 'USED_RECON',
    checklistItems: [
      { item: 'ล้างห้องสายพานและตรวจเช็กระยะ', checked: true },
      { item: 'ทำความสะอาดชุดสีรอบคัน', checked: true },
    ],
    externalLaborCost: 500,
    externalLaborNote: 'ค่าล้างทำความสะอาดดีเทลลิ่ง',
    qcStatus: 'QC_PASSED',
    qcNote: 'ผ่าน QC พร้อมขาย',
    inspectedBy: userMap.INSPECTION._id,
    qcPassedAt: daysAgo(16),
    createdBy: userMap.INVENTORY._id,
  });

  // 11. Sales Deals (Doc 3)
  // Deal 1: ADV 160 + Bundled Accessories (YSS Shock + Windshield) -> READY FOR DELIVERY (All 3 locks satisfied!)
  const advBundle = [
    {
      productId: productMap['ACC-YSS-GSPORT']._id,
      sku: 'ACC-YSS-GSPORT',
      name: productMap['ACC-YSS-GSPORT'].name,
      qty: 1,
      unitPrice: 4950,
      unitCost: 3400,
    },
    {
      productId: productMap['ACC-SHIELD-ADV']._id,
      sku: 'ACC-SHIELD-ADV',
      name: productMap['ACC-SHIELD-ADV'].name,
      qty: 1,
      unitPrice: 1850,
      unitCost: 1100,
    },
  ];
  const advBundleTotal = 4950 + 1850; // 6800
  const advCalc = calculateFinance({
    vehiclePrice: 99900,
    bundledAccessoriesTotal: advBundleTotal,
    discountAmount: 0,
    downPayment: 16700,
    tradeInValue: 0,
    flatRateMonthly: 1.45,
    termMonths: 36,
    fee: 1500,
  });

  const dealAdv = await SalesDeal.create({
    docNo: await generateDocNo('STL'),
    customerId: customers[0]._id,
    vehicleId: vAdv._id,
    saleType: 'FINANCE',
    vehiclePrice: 99900,
    bundledAccessories: advBundle,
    accessoriesStockDeducted: false,
    freebies: [
      { name: 'หมวกกันน็อกเต็มใบ BW Edition', qty: 1 },
      { name: 'กรอบป้ายทะเบียนกันน้ำ + พวงกุญแจ', qty: 1 },
    ],
    discountAmount: 0,
    discountApprovalStatus: 'NOT_REQUIRED',
    financeInfo: {
      financeCompanyId: financeMap[0]._id,
      downPayment: 16700,
      financeAmount: advCalc.financeAmount,
      flatRate: 1.45,
      fee: 1500,
      termMonths: 36,
      monthlyPayment: advCalc.monthlyPayment,
      financeStatus: 'APPROVED',
      submittedAt: daysAgo(5),
      approvedAt: daysAgo(3),
      financeNote: 'อนุมัติวงเงินรวมชุดแต่ง 90,000 บาท เรียบร้อย',
    },
    payments: [
      {
        type: 'BOOKING',
        amount: 3000,
        method: 'TRANSFER',
        paidAt: daysAgo(5),
        referenceNo: 'TRF-882910',
        note: 'เงินจองรถ',
        verifiedBy: userMap.ACCOUNTING._id,
        verifiedAt: daysAgo(5),
      },
      {
        type: 'DOWN',
        amount: 13700,
        method: 'TRANSFER',
        paidAt: daysAgo(2),
        referenceNo: 'TRF-991044',
        note: 'ชำระเงินดาวน์ส่วนที่เหลือครบถ้วน',
        verifiedBy: userMap.ACCOUNTING._id,
        verifiedAt: daysAgo(2),
      },
    ],
    costingSnapshot: {
      purchaseCost: 87000,
      reconPartsCost: 0,
      reconLaborCost: 0,
      accessoryCost: 0,
      otherCost: 0,
      bundledAccessoryCost: 4500,
      totalCost: 91500,
      totalRevenue: 106700,
      netProfit: 15200,
    },
    settlementStatus: 'PAYMENT_VERIFIED',
    verifiedBy: userMap.ACCOUNTING._id,
    verifiedAt: daysAgo(2),
    reservationExpiresAt: daysLater(5),
    salesPersonId: userMap.SALES._id,
    note: 'พร้อมปล่อยรถส่งมอบให้ลูกค้า (ผ่านครบทั้ง 3 เงื่อนไขล็อก)',
  });

  // Accessory install prep (QC_PASSED) for ADV 160 so all 3 locks pass!
  await VehiclePrep.create({
    docNo: await generateDocNo('PRP'),
    vehicleId: vAdv._id,
    salesDealId: dealAdv._id,
    prepType: 'ACCESSORY_INSTALL',
    checklistItems: [
      { item: 'ติดตั้งโช้คหลังแต่ง YSS G-Sport ขันปอนด์ตามสเปก', checked: true },
      { item: 'ติดตั้งชิวหน้าทรงสูง Smoke Tourer', checked: true },
      { item: 'ทดสอบการทรงตัวและตรวจ QC ก่อนส่งมอบ', checked: true },
    ],
    qcStatus: 'QC_PASSED',
    qcNote: 'ติดตั้งชุดแต่งพ่วงไฟแนนซ์เรียบร้อย ผ่าน QC พร้อมปล่อยรถ',
    inspectedBy: userMap.INSPECTION._id,
    qcPassedAt: daysAgo(1),
    createdBy: userMap.SALES._id,
  });

  // Deal 2: XMAX 300 -> FINANCE_PENDING + Special Discount PENDING (to test Approval Center & Hard Lock block)
  const xmaxCalc = calculateFinance({
    vehiclePrice: 159000,
    bundledAccessoriesTotal: 0,
    discountAmount: 4000,
    downPayment: 35000,
    tradeInValue: 0,
    flatRateMonthly: 1.8,
    termMonths: 36,
    fee: 1500,
  });

  await SalesDeal.create({
    docNo: await generateDocNo('STL'),
    customerId: customers[1]._id,
    vehicleId: vXmax._id,
    saleType: 'FINANCE',
    vehiclePrice: 159000,
    bundledAccessories: [],
    freebies: [{ name: 'ฟรีค่าโอนทะเบียน', qty: 1 }],
    discountAmount: 4000,
    discountReason: 'ลูกค้าเก่าซื้อคันที่ 2 ขอส่วนลดพิเศษ 4,000 บาท',
    discountApprovalStatus: 'PENDING',
    financeInfo: {
      financeCompanyId: financeMap[1]._id,
      downPayment: 35000,
      financeAmount: xmaxCalc.financeAmount,
      flatRate: 1.8,
      fee: 1500,
      termMonths: 36,
      monthlyPayment: xmaxCalc.monthlyPayment,
      financeStatus: 'SUBMITTED',
      submittedAt: daysAgo(1),
      financeNote: 'รอผลพิจารณาไฟแนนซ์ ที ลีสซิ่ง',
    },
    payments: [
      {
        type: 'BOOKING',
        amount: 5000,
        method: 'QR',
        paidAt: daysAgo(1),
        referenceNo: 'QR-774512',
        note: 'รับจองรถรอผลไฟแนนซ์',
      },
    ],
    costingSnapshot: {
      purchaseCost: 135000,
      reconPartsCost: 0,
      reconLaborCost: 500,
      accessoryCost: 0,
      otherCost: 0,
      bundledAccessoryCost: 0,
      totalCost: 135500,
      totalRevenue: 155000,
      netProfit: 19500,
    },
    settlementStatus: 'PENDING',
    reservationExpiresAt: daysLater(6),
    salesPersonId: userMap.SALES._id,
    note: 'รออนุมัติส่วนลดพิเศษจากฝ่ายบริหาร และรอผลไฟแนนซ์',
  });

  // 12. Sample Service Jobs
  await ServiceJob.create({
    jobNo: await generateDocNo('JOB'),
    jobType: 'REPAIR',
    claimCategory: 'NONE',
    customerId: customers[2]._id,
    vehicleInfo: {
      brand: 'HONDA',
      model: 'PCX 160',
      licensePlate: '5ขง 7721 กทม',
      vin: 'MLHKF4700P5009911',
      mileage: 12400,
      color: 'ดำด้าน',
    },
    symptomOrRequest: 'เช็กระยะ 12,000 กม. เปลี่ยนน้ำมันเครื่องและผ้าเบรกหน้า',
    mechanicNote: 'ผ้าเบรกหน้าใกล้หมด แนะนำเปลี่ยนใหม่',
    issuedParts: [
      {
        productId: productMap['CAR-OIL-HND-AT']._id,
        sku: 'CAR-OIL-HND-AT',
        name: productMap['CAR-OIL-HND-AT'].name,
        qty: 1,
        unitPrice: 225,
        unitCost: 135,
        totalPrice: 225,
        issuedBy: userMap.INVENTORY._id,
      },
      {
        productId: productMap['PRT-BRK-HND160']._id,
        sku: 'PRT-BRK-HND160',
        name: productMap['PRT-BRK-HND160'].name,
        qty: 1,
        unitPrice: 380,
        unitCost: 210,
        totalPrice: 380,
        issuedBy: userMap.INVENTORY._id,
      },
    ],
    laborItems: [{ description: 'ค่าแรงเช็กระยะ 12,000 กม. + เปลี่ยนผ้าเบรก', amount: 300 }],
    status: 'IN_PROGRESS',
    createdBy: userMap.SALES._id,
  });

  await ServiceJob.create({
    jobNo: await generateDocNo('JOB'),
    jobType: 'CLAIM',
    claimCategory: 'OEM_HONDA_YAMAHA',
    claimReferenceNo: 'CLM-YMH-2026-089',
    customerId: customers[3]._id,
    vehicleInfo: {
      brand: 'YAMAHA',
      model: 'Aerox',
      licensePlate: '9ขต 5541 กทม',
      vin: 'MLESG6402R5008812',
      mileage: 4100,
      color: 'น้ำเงิน-ดำ',
    },
    symptomOrRequest: 'เคลมประกันศูนย์ Yamaha แบตเตอรี่เสื่อมก่อนระยะเวลา',
    mechanicNote: 'ตรวจวัดค่า CCA ต่ำกว่ามาตรฐาน ส่งเรื่องเคลมศูนย์ใหญ่แล้ว',
    laborItems: [{ description: 'ค่าบริการตรวจเช็กและดำเนินการเคลมศูนย์', amount: 250 }],
    status: 'WAIT_CLAIM_APPROVAL',
    createdBy: userMap.SALES._id,
  });

  // 13. Sample Accounting Docs (Tax Invoice POS, AP Supplier, Payment Voucher)
  const posVat = calculateVAT({ amount: 1140, vatMode: 'INCLUSIVE' });
  await AccountingDoc.create({
    docNo: await generateDocNo('INV'),
    docType: 'TAX_INV_RECEIPT',
    refType: 'POS',
    partyName: customers[2].fullName,
    partyTaxId: customers[2].idCardOrTaxId,
    partyAddress: customers[2].address,
    partyPhone: customers[2].phone,
    items: [
      { description: productMap['ACC-MIRROR-CNC'].name, qty: 1, unitPrice: 890, amount: 890 },
      { description: productMap['CAR-WASH-WAX'].name, qty: 1, unitPrice: 250, amount: 250 },
    ],
    vatMode: 'INCLUSIVE',
    subtotal: posVat.subtotal,
    vatAmount: posVat.vatAmount,
    grandTotal: posVat.grandTotal,
    paidAmount: posVat.grandTotal,
    paymentMethod: 'QR',
    payments: [
      {
        amount: posVat.grandTotal,
        method: 'QR',
        paidAt: daysAgo(2),
        referenceNo: 'POS-QR-001',
        recordedBy: userMap.SALES._id,
      },
    ],
    status: 'PAID',
    issueDate: daysAgo(2),
    issuedBy: userMap.SALES._id,
  });

  const apVat = calculateVAT({ amount: 171500, vatMode: 'INCLUSIVE' });
  await AccountingDoc.create({
    docNo: await generateDocNo('APS'),
    docType: 'AP_SUPPLIER',
    refType: 'PurchaseAppraisal',
    refId: poHonda._id,
    refDocNo: poHonda.docNo,
    partyName: hondaDealer.name,
    partyTaxId: hondaDealer.taxId,
    partyAddress: hondaDealer.address,
    partyPhone: hondaDealer.phone,
    items: [
      { description: 'Honda PCX 160 ABS RoadSync (ขาวมุก)', qty: 1, unitPrice: 84500, amount: 84500 },
      { description: 'Honda ADV 160 Standard ABS (แดง-ดำ)', qty: 1, unitPrice: 87000, amount: 87000 },
    ],
    vatMode: 'INCLUSIVE',
    subtotal: apVat.subtotal,
    vatAmount: apVat.vatAmount,
    grandTotal: apVat.grandTotal,
    paidAmount: 0,
    status: 'UNPAID',
    issueDate: daysAgo(12),
    dueDate: daysLater(18),
    note: 'เจ้าหนี้ซื้อรถใหม่ Honda เครดิต 30 วัน',
    issuedBy: userMap.ACCOUNTING._id,
  });

  await AccountingDoc.create({
    docNo: await generateDocNo('PV'),
    docType: 'PAYMENT_VOUCHER',
    refType: 'PurchaseAppraisal',
    refId: aprFilano._id,
    refDocNo: aprFilano.docNo,
    partyName: 'นางสาวกานดา สดใส',
    partyTaxId: '1100800556677',
    partyAddress: 'นนทบุรี',
    partyPhone: '084-556-7788',
    items: [
      {
        description: 'ค่ารับซื้อรถจักรยานยนต์มือ 2 Yamaha Grand Filano Hybrid ทะเบียน 6ขค 4512 กทม',
        qty: 1,
        unitPrice: 44000,
        amount: 44000,
      },
    ],
    vatMode: 'NO_VAT',
    subtotal: 44000,
    vatAmount: 0,
    grandTotal: 44000,
    paidAmount: 44000,
    paymentMethod: 'TRANSFER',
    payments: [
      {
        amount: 44000,
        method: 'TRANSFER',
        paidAt: daysAgo(3),
        referenceNo: 'PV-TRF-44000',
        recordedBy: userMap.ACCOUNTING._id,
      },
    ],
    status: 'PAID',
    issueDate: daysAgo(3),
    note: 'โอนเงินค่ารับซื้อรถมือ 2 ให้เจ้าของรถเดิมเรียบร้อย',
    issuedBy: userMap.ACCOUNTING._id,
  });

  // Sample Stock Movement (Pending Audit Adjustment for Approval Center!)
  await StockMovement.create({
    docNo: await generateDocNo('AUD'),
    productId: productMap['ACC-GRIP-RCB']._id,
    type: 'AUDIT_ADJUST',
    bucket: 'SELLABLE',
    qtyChange: -2,
    unitCost: 240,
    refDocType: 'STOCK_AUDIT',
    performedBy: userMap.INVENTORY._id,
    note: 'ตรวจนับสต็อกประจำเดือนพบปลอกแฮนด์ชำรุดจากการจัดเก็บ 2 คู่ ขอปรับลดยอด',
    approvalStatus: 'PENDING',
  });

  // Sample Audit Log
  await AuditLog.create({
    userId: userMap.MANAGEMENT._id,
    userSnapshot: {
      username: userMap.MANAGEMENT.username,
      fullName: userMap.MANAGEMENT.fullName,
      role: userMap.MANAGEMENT.role,
    },
    action: 'SYSTEM_SEED',
    entity: 'System',
    note: 'สร้างข้อมูลเริ่มต้นระบบ BW MOTOR DMS & ERP เรียบร้อยแล้ว',
  });

  console.log('[Seed] สร้างข้อมูลตัวอย่างครบทุกโมดูลเรียบร้อยแล้ว!');
  await mongoose.disconnect();
}

seed().catch((err) => {
  console.error('[Seed Error]', err);
  process.exit(1);
});
