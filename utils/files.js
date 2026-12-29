const fs = require('fs');
const path = require('path');
const storage = require('../config/storage');

// Delete one stored file by NAME. path.basename blocks "../" tricks.
exports.removeStoredFile = (name) => {
  if (!name) return;
  fs.unlink(path.join(storage.privateDir, path.basename(name)), () => {});
};

// Delete every file multer saved for this request (used when a request fails).
// Synchronous on purpose: the files are gone before the error response is sent.
exports.removeUploadedFiles = (req) => {
  const all = Object.values(req.files || {}).flat();
  all.forEach((f) => {
    try {
      fs.unlinkSync(f.path);
    } catch (e) {
      /* already gone */
    }
  });
};
