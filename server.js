require('dotenv').config();
const app = require('./src/app');
const { connectDB } = require('./src/config/db');
const { getDriveStatus } = require('./src/services/driveService');

const PORT = process.env.PORT || 3000;

async function startServer() {
  try {
    await connectDB();
    const drive = getDriveStatus();
    console.log(`[Storage] โหมดจัดเก็บไฟล์: ${drive.mode} (${drive.message})`);

    app.listen(PORT, () => {
      console.log(`[BW MOTOR DMS & ERP] เซิร์ฟเวอร์พร้อมใช้งานที่ http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('[Startup Error] ไม่สามารถเริ่มระบบได้:', err.message);
    process.exit(1);
  }
}

process.on('unhandledRejection', (reason) => {
  console.error('[Unhandled Rejection]', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[Uncaught Exception]', err);
  process.exit(1);
});

startServer();
