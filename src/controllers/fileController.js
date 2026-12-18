const { uploadFile, streamFileToResponse, getDriveStatus } = require('../services/driveService');
const { createError } = require('../middlewares/errorHandler');

async function uploadFiles(req, res, next) {
  try {
    const files = req.files || (req.file ? [req.file] : []);
    if (!files.length) {
      throw createError(400, 'กรุณาเลือกไฟล์รูปภาพหรือเอกสารที่ต้องการอัปโหลด');
    }

    const category = req.body.category || 'General';
    const entityKey = req.body.entityKey || '';
    const caption = req.body.caption || '';
    const subFolder = req.body.subFolder || caption || '';

    const results = [];
    for (const file of files) {
      const uploaded = await uploadFile({
        file,
        category,
        entityKey,
        subFolder,
        userId: req.user?._id,
      });
      results.push({
        ...uploaded,
        caption,
        url: `/api/files/${uploaded.fileId}`,
      });
    }

    return res.status(201).json({
      success: true,
      message: `อัปโหลดไฟล์สำเร็จ ${results.length} ไฟล์`,
      data: results,
    });
  } catch (err) {
    next(err);
  }
}

async function getFile(req, res, next) {
  try {
    const { fileId } = req.params;
    await streamFileToResponse(fileId, res);
  } catch (err) {
    next(err);
  }
}

function storageStatus(req, res, next) {
  try {
    return res.json({
      success: true,
      data: getDriveStatus(),
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = { uploadFiles, getFile, storageStatus };
