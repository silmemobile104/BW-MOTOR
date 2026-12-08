require('dotenv').config();
const mongoose = require('mongoose');
const app = require('./src/app');
const { connectDB } = require('./src/config/db');
const { getDriveStatus } = require('./src/services/driveService');

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

let server;

async function startServer() {
  try {
    await connectDB();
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
