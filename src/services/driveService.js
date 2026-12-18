const { Readable } = require('stream');
const mongoose = require('mongoose');
const { google } = require('googleapis');
const StoredFile = require('../models/StoredFile');

const folderCache = new Map();

function getDriveCredentials() {
  return {
    clientId: (process.env.GOOGLE_DRIVE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || '').trim(),
    clientSecret: (process.env.GOOGLE_DRIVE_CLIENT_SECRET || process.env.GOOGLE_CLIENT_SECRET || '').trim(),
    refreshToken: (process.env.GOOGLE_DRIVE_REFRESH_TOKEN || process.env.GOOGLE_REFRESH_TOKEN || '').trim(),
    redirectUri:
      (
        process.env.GOOGLE_DRIVE_REDIRECT_URI ||
        process.env.GOOGLE_REDIRECT_URI ||
        'https://developers.google.com/oauthplayground'
      ).trim(),
    rootFolderName: (process.env.GOOGLE_DRIVE_ROOT_FOLDER_NAME || 'BW_MOTOR').trim() || 'BW_MOTOR',
    rootFolderId: (process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID || process.env.GOOGLE_DRIVE_FOLDER_ID || '').trim(),
  };
}

function isDriveConfigured() {
  const { clientId, clientSecret, refreshToken } = getDriveCredentials();
  return Boolean(clientId && clientSecret && refreshToken);
}

function getDriveStatus() {
  const configured = isDriveConfigured();
  const { rootFolderName } = getDriveCredentials();
  return {
    configured,
    mode: configured ? 'GOOGLE_DRIVE' : 'MONGODB_FALLBACK',
    rootFolder: rootFolderName,
    message: configured
      ? `เชื่อมต่อ Google Drive OAuth2 พร้อมใช้งาน (จัดเก็บไฟล์แยกไว้ในโฟลเดอร์ ${rootFolderName} บน My Drive)`
      : 'ยังไม่ได้ตั้งค่า Google Drive OAuth2 ในไฟล์ .env — ระบบกำลังใช้โหมดสำรอง (MongoDB Binary Buffer) เพื่อทดสอบอัปโหลดได้โดยไม่เขียนลง Disk',
  };
}

function getDriveClient() {
  const { clientId, clientSecret, refreshToken, redirectUri } = getDriveCredentials();
  const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
  oauth2Client.setCredentials({
    refresh_token: refreshToken,
  });
  return google.drive({ version: 'v3', auth: oauth2Client });
}

function sanitizeFolderName(name, fallback = 'ทั่วไป') {
  const cleaned = String(name || '')
    .replace(/[\\/]+/g, '-')
    .replace(/\s*-\s*/g, '-')
    .replace(/['"]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

async function findOrCreateFolder(drive, name, parentId = null) {
  const safeName = sanitizeFolderName(name, 'ทั่วไป');
  const cacheKey = `${parentId || 'root'}/${safeName}`;
  if (folderCache.has(cacheKey)) {
    return folderCache.get(cacheKey);
  }

  let q = `mimeType='application/vnd.google-apps.folder' and name='${safeName.replace(/'/g, "\\'")}' and trashed=false`;
  if (parentId) {
    q += ` and '${parentId}' in parents`;
  } else {
    q += ` and 'root' in parents`;
  }

  const res = await drive.files.list({
    q,
    fields: 'files(id, name)',
    spaces: 'drive',
    pageSize: 1,
  });

  if (res.data.files && res.data.files.length > 0) {
    const id = res.data.files[0].id;
    folderCache.set(cacheKey, id);
    return id;
  }

  const fileMetadata = {
    name: safeName,
    mimeType: 'application/vnd.google-apps.folder',
    ...(parentId ? { parents: [parentId] } : {}),
  };

  const created = await drive.files.create({
    requestBody: fileMetadata,
    fields: 'id',
  });

  const id = created.data.id;
  folderCache.set(cacheKey, id);
  return id;
}

/**
 * Resolve nested path like ["BW_MOTOR", "Vehicles", "MLHJA14..."]
 */
async function ensureFolderPath(drive, segments) {
  const { rootFolderId } = getDriveCredentials();
  let parentId = rootFolderId || null;
  const effectiveSegments = rootFolderId ? segments.slice(1) : segments;
  for (const seg of effectiveSegments) {
    if (!seg) continue;
    parentId = await findOrCreateFolder(drive, seg, parentId);
  }
  return parentId;
}

function buildFolderSegments(category = 'General', entityKey = '', subFolder = '') {
  const { rootFolderName: root } = getDriveCredentials();
  const now = new Date();
  const yyyyMm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  let segments;
  switch (String(category).toUpperCase()) {
    case 'VEHICLES':
      segments = [root, 'คลังรถ', entityKey || 'ไม่ระบุVIN'];
      break;
    case 'APPRAISALS':
      segments = [root, 'ใบที่ 1 ประเมินรับซื้อมือ 2', entityKey || yyyyMm];
      break;
    case 'PREPS':
      segments = [root, 'ใบที่ 2 เตรียมรถและQC', entityKey || yyyyMm];
      break;
    case 'DELIVERIES':
      segments = [root, 'ใบที่ 4 ส่งมอบรถ', entityKey || yyyyMm];
      break;
    case 'JOBS':
      segments = [root, 'ใบงานศูนย์บริการ', entityKey || yyyyMm];
      break;
    case 'ACCOUNTING':
      segments = [root, 'การเงินและบัญชี', entityKey || yyyyMm];
      break;
    case 'ACCOUNTING_JV':
    case 'JV':
      segments = [root, 'Accounting', 'JV', entityKey || yyyyMm];
      break;
    default:
      segments = [root, 'เอกสารทั่วไป', yyyyMm];
      break;
  }

  const cleanSub = subFolder ? sanitizeFolderName(subFolder, '') : '';
  if (cleanSub) {
    segments.push(cleanSub);
  }
  return segments;
}

/**
 * Upload multer memoryStorage file to Google Drive (or MongoDB fallback)
 * Returns { fileId, storageMode, folderPath, originalName, mimeType, size }
 */
async function uploadFile({ file, category = 'General', entityKey = '', subFolder = '', userId = null }) {
  const segments = buildFolderSegments(category, entityKey, subFolder);
  const folderPath = segments.join('/');
  const safeFileName = `${Date.now()}_${file.originalname.replace(/[^a-zA-Z0-9._-\u0E00-\u0E7F]/g, '_')}`;

  if (isDriveConfigured()) {
    try {
      const drive = getDriveClient();
      const folderId = await ensureFolderPath(drive, segments);

      const response = await drive.files.create({
        requestBody: {
          name: safeFileName,
          parents: [folderId],
        },
        media: {
          mimeType: file.mimetype,
          body: Readable.from(file.buffer),
        },
        fields: 'id, name, mimeType, size',
      });

      return {
        fileId: response.data.id,
        storageMode: 'GOOGLE_DRIVE',
        folderPath,
        originalName: file.originalname,
        mimeType: file.mimetype,
        size: file.size,
      };
    } catch (driveErr) {
      console.error('[GoogleDrive] อัปโหลดไม่สำเร็จ สลับใช้โหมดสำรอง MongoDB:', driveErr.message);
      // Graceful fallback if token expired or network unavailable
    }
  }

  const stored = await StoredFile.create({
    originalName: file.originalname,
    mimeType: file.mimetype,
    size: file.size,
    folderPath,
    data: file.buffer,
    uploadedBy: userId,
  });

  return {
    fileId: `localdb_${stored._id}`,
    storageMode: 'MONGODB_FALLBACK',
    folderPath,
    originalName: file.originalname,
    mimeType: file.mimetype,
    size: file.size,
  };
}

/**
 * Stream file from Google Drive or MongoDB fallback directly to Express response
 */
async function streamFileToResponse(fileId, res) {
  if (!fileId) {
    return res.status(404).json({ success: false, message: 'ไม่พบรหัสไฟล์' });
  }

  if (String(fileId).startsWith('localdb_')) {
    const id = String(fileId).replace('localdb_', '');
    if (!mongoose.isValidObjectId(id)) {
      return res.status(404).json({ success: false, message: 'ไม่พบไฟล์ในระบบสำรอง' });
    }
    const stored = await StoredFile.findById(id);
    if (!stored) {
      return res.status(404).json({ success: false, message: 'ไม่พบไฟล์ในระบบสำรอง' });
    }
    res.setHeader('Content-Type', stored.mimeType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader(
      'Content-Disposition',
      `inline; filename="${encodeURIComponent(stored.originalName)}"`
    );
    return res.send(stored.data);
  }

  if (!isDriveConfigured()) {
    return res.status(503).json({
      success: false,
      message: 'ไฟล์นี้จัดเก็บอยู่บน Google Drive แต่ระบบยังไม่ได้ตั้งค่า OAuth2 Credentials',
    });
  }

  const drive = getDriveClient();
  const meta = await drive.files.get({
    fileId,
    fields: 'name, mimeType',
  });

  const fileStream = await drive.files.get(
    { fileId, alt: 'media' },
    { responseType: 'stream' }
  );

  res.setHeader('Content-Type', meta.data.mimeType || 'application/octet-stream');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader(
    'Content-Disposition',
    `inline; filename="${encodeURIComponent(meta.data.name || 'file')}"`
  );

  fileStream.data.on('error', (err) => {
    console.error('[GoogleDrive Stream Error]', err.message);
    if (!res.headersSent) {
      res.status(502).json({ success: false, message: 'ไม่สามารถดึงไฟล์จาก Google Drive ได้' });
    }
  });

  fileStream.data.pipe(res);
}

module.exports = {
  isDriveConfigured,
  getDriveStatus,
  sanitizeFolderName,
  buildFolderSegments,
  uploadFile,
  streamFileToResponse,
};
