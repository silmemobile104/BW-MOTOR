const mongoose = require('mongoose');

// Used ONLY for Graceful Fallback when Google Drive OAuth2 credentials are not configured in .env.
// Prevents writing files to ephemeral disk on Render.com while allowing complete image upload/preview testing.
const storedFileSchema = new mongoose.Schema(
  {
    originalName: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
    folderPath: { type: String, default: 'BW_MOTOR/General' },
    data: { type: Buffer, required: true },
    uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'stored_files' }
);

module.exports = mongoose.model('StoredFile', storedFileSchema);
