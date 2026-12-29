const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const storage = require('../config/storage');
const ApiError = require('../utils/ApiError');
const { removeUploadedFiles } = require('../utils/files');

// Random file name; the extension comes from the checked type, never from the user's file name.
const diskStorage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, storage.privateDir),
  filename: (req, file, cb) =>
    cb(null, crypto.randomBytes(24).toString('hex') + storage.allowedMimeTypes[file.mimetype]),
});

const uploader = multer({
  storage: diskStorage,
  limits: { fileSize: storage.maxFileSize, files: 3 },
  fileFilter: (req, file, cb) =>
    storage.allowedMimeTypes[file.mimetype]
      ? cb(null, true)
      : cb(new ApiError(400, 'INVALID_FILE', 'Only jpg, png or webp images are allowed')),
}).fields([
  { name: 'photo', maxCount: 1 },
  { name: 'cnicFront', maxCount: 1 },
  { name: 'cnicBack', maxCount: 1 },
]);

// The mimetype header can be faked, so also check the first bytes of the real file.
const SIGNATURES = {
  '.jpg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  '.png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  '.webp': (b) => b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP',
};

const looksLikeImage = (file) => {
  const ext = storage.allowedMimeTypes[file.mimetype];
  const head = Buffer.alloc(12);
  const fd = fs.openSync(file.path, 'r');
  try {
    fs.readSync(fd, head, 0, 12, 0);
  } finally {
    fs.closeSync(fd);
  }
  return SIGNATURES[ext](head);
};

// multer only handles multipart requests; JSON requests pass straight through.
module.exports = (req, res, next) => {
  uploader(req, res, (err) => {
    if (err) {
      if (err.code === 'LIMIT_FILE_SIZE') return next(new ApiError(413, 'FILE_TOO_LARGE', 'Each image must be 5 MB or smaller'));
      if (err instanceof multer.MulterError) return next(new ApiError(400, 'INVALID_FILE', err.message));
      return next(err);
    }
    const files = Object.values(req.files || {}).flat();
    if (!files.every(looksLikeImage)) {
      removeUploadedFiles(req);
      return next(new ApiError(400, 'INVALID_FILE', 'One of the files is not a real jpg, png or webp image'));
    }
    next();
  });
};
