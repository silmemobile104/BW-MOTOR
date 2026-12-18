function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  // Multer errors
  if (err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        success: false,
        message: 'ขนาดไฟล์เกินกำหนด (สูงสุด 8 MB ต่อไฟล์)',
      });
    }
    return res.status(400).json({
      success: false,
      message: `ข้อผิดพลาดในการอัปโหลดไฟล์: ${err.message}`,
    });
  }

  // Mongoose Validation Error
  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors).map((e) => e.message);
    return res.status(400).json({
      success: false,
      message: messages.join(' | '),
      errors: messages,
    });
  }

  // Mongoose Duplicate Key Error
  if (err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'ข้อมูล';
    const fieldMap = {
      vin: 'เลขตัวถัง (VIN)',
      engineNo: 'เลขเครื่องยนต์',
      sku: 'รหัสสินค้า (SKU)',
      username: 'ชื่อผู้ใช้',
      docNo: 'เลขที่เอกสาร',
      jobNo: 'เลขที่ใบงาน',
      reqNo: 'เลขที่ใบเบิกอะไหล่',
      entryNo: 'เลขที่ใบสำคัญรายวัน',
      code: 'รหัสบัญชี / รหัสบริการ',
      modelCode: 'รหัสรุ่นรถ',
      name: 'ชื่อรายการ',
    };
    const label = fieldMap[field] || field;
    return res.status(409).json({
      success: false,
      message: `${label} นี้มีอยู่ในระบบแล้ว กรุณาตรวจสอบข้อมูลซ้ำ`,
    });
  }

  // Mongoose CastError (invalid ObjectId)
  if (err.name === 'CastError') {
    return res.status(400).json({
      success: false,
      message: 'รูปแบบรหัสอ้างอิงข้อมูลไม่ถูกต้อง',
    });
  }

  const statusCode = err.statusCode || 500;
  if (statusCode >= 500) {
    console.error('[Server Error]', err);
  }

  return res.status(statusCode).json({
    success: false,
    message: err.message || 'เกิดข้อผิดพลาดภายในระบบ กรุณาลองใหม่อีกครั้ง',
    ...(err.details ? { details: err.details } : {}),
  });
}

function createError(statusCode, message, details = null) {
  const error = new Error(message);
  error.statusCode = statusCode;
  if (details) error.details = details;
  return error;
}

module.exports = { errorHandler, createError };
