require('dotenv').config();
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const app = require('./src/app');
const { connectDB } = require('./src/config/db');
const { getDriveStatus } = require('./src/services/driveService');
const { ROLE_LIST } = require('./src/config/constants');
const { DEFAULT_ROLE_MENUS, clearPermissionCache } = require('./src/services/permissionService');
const { ensureDefaultServiceCatalog } = require('./src/controllers/serviceCatalogController');
const { ensureDefaultAccounts } = require('./src/services/ledgerService');
const RolePermission = require('./src/models/RolePermission');
const Counter = require('./src/models/Counter');
const User = require('./src/models/User');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

let server;

async function ensureBootstrapDefaults() {
  try {
    await ensureDefaultServiceCatalog();
    await ensureDefaultAccounts();

    for (const role of ROLE_LIST) {
      await RolePermission.updateOne(
        { role },
        { $setOnInsert: { role, menus: DEFAULT_ROLE_MENUS[role] || [] } },
        { upsert: true }
      );
    }

    const migrationKey = 'MIGRATION_MECHANIC_MODULE_V1';
    const prevMig = await Counter.findOneAndUpdate(
      { key: migrationKey },
      { $setOnInsert: { key: migrationKey, seq: 1 } },
      { upsert: true, new: false }
    );
    if (!prevMig) {
      await RolePermission.updateMany(
        { role: { $in: ['MANAGEMENT', 'INVENTORY', 'INSPECTION', 'ACCOUNTING', 'MECHANIC'] } },
        { $addToSet: { menus: 'part-requisitions' } }
      );
      clearPermissionCache();

      const hasMechanic = await User.exists({ role: 'MECHANIC' });
      const hasMechUser = await User.exists({ username: 'mechanic1' });
      if (!hasMechanic && !hasMechUser) {
        const passwordHash = await bcrypt.hash('123456', 10);
        await User.create({
          username: 'mechanic1',
          fullName: 'ช่างเทคนิค (ฝ่ายช่าง)',
          role: 'MECHANIC',
          passwordHash,
          isActive: true,
        });
      }
    }

    const ledgerMigKey = 'MIGRATION_LEDGER_REPORTS_V1';
    const prevLedgerMig = await Counter.findOneAndUpdate(
      { key: ledgerMigKey },
      { $setOnInsert: { key: ledgerMigKey, seq: 1 } },
      { upsert: true, new: false }
    );
    if (!prevLedgerMig) {
      await RolePermission.updateMany(
        { role: { $in: ['MANAGEMENT', 'ACCOUNTING'] } },
        { $addToSet: { menus: 'financial-reports' } }
      );
      clearPermissionCache();
    }
  } catch (err) {
    console.warn('[Bootstrap Warning]', err.message);
  }
}

async function startServer() {
  try {
    await connectDB();
    await ensureBootstrapDefaults();
    const drive = getDriveStatus();
    console.log(`[Storage] โหมดจัดเก็บไฟล์: ${drive.mode} (${drive.message})`);

    server = app.listen(PORT, HOST, () => {
      console.log(`[BW MOTOR DMS & ERP] เซิร์ฟเวอร์พร้อมใช้งานที่ http://localhost:${PORT}`);
    });

    // Render.com recommended Node.js timeouts (prevents intermittent 502 behind Render proxy)
    server.keepAliveTimeout = 120000;
    server.headersTimeout = 125000;
  } catch (err) {
    console.error('[Startup Error] ไม่สามารถเริ่มระบบได้:', err.message);
    process.exit(1);
  }
}

async function shutdown(signal) {
  console.log(`[Shutdown] ได้รับสัญญาณ ${signal} กำลังปิดเซิร์ฟเวอร์อย่างปลอดภัย...`);
  try {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
  } catch (err) {
    console.error('[Shutdown Error]', err.message);
  } finally {
    process.exit(0);
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', (reason) => {
  console.error('[Unhandled Rejection]', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[Uncaught Exception]', err);
  process.exit(1);
});

startServer();
