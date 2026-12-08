const mongoose = require('mongoose');

async function connectDB() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('กรุณากำหนดค่า MONGODB_URI ในไฟล์ .env ก่อนเริ่มระบบ');
  }

  mongoose.set('strictQuery', true);

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
  });

  console.log(`[MongoDB] เชื่อมต่อฐานข้อมูลสำเร็จ: ${mongoose.connection.name}`);
}

module.exports = { connectDB };
