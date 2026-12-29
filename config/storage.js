const fs = require('fs');
const path = require('path');

// Private folder OUTSIDE public/. Files here are only served through an authenticated route.
const privateDir = path.join(__dirname, '..', 'storage', 'private');
fs.mkdirSync(privateDir, { recursive: true });

module.exports = {
  privateDir,
  maxFileSize: 5 * 1024 * 1024, // 5 MB
  allowedMimeTypes: { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' },
};
