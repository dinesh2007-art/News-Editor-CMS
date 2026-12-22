const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const multer = require('multer');
const config = require('../config/env');
const { AppError } = require('./errorHandler');

const MAX_IMAGE_SIZE = 2 * 1024 * 1024; // 2 MB

const ALLOWED_MIME_TYPES = Object.freeze({
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
});

function ensureUploadDir() {
  fs.mkdirSync(config.uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination(_req, _file, cb) {
    try {
      ensureUploadDir();
      cb(null, config.uploadDir);
    } catch (err) {
      cb(err);
    }
  },
  filename(_req, file, cb) {
    const ext = ALLOWED_MIME_TYPES[file.mimetype];
    if (!ext) {
      return cb(new AppError(400, 'Only JPEG, PNG, and WebP images are allowed'));
    }
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

function fileFilter(_req, file, cb) {
  if (!ALLOWED_MIME_TYPES[file.mimetype]) {
    return cb(new AppError(400, 'Only JPEG, PNG, and WebP images are allowed'));
  }
  cb(null, true);
}

const uploadSingleImage = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_IMAGE_SIZE,
    files: 1,
  },
}).single('image');

const uploadSingleAvatar = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_IMAGE_SIZE,
    files: 1,
  },
}).single('avatar');

function verifyImageMagicBytes(filePath, mimeType) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buffer, 0, 12, 0);

    if (mimeType === 'image/jpeg') {
      return (
        bytesRead >= 3 &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff
      );
    }
    if (mimeType === 'image/png') {
      return (
        bytesRead >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a
      );
    }
    if (mimeType === 'image/webp') {
      return (
        bytesRead >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    }
    return false;
  } finally {
    fs.closeSync(fd);
  }
}

function safeUnlink(filePath) {
  if (!filePath) return;
  try {
    fs.unlinkSync(filePath);
  } catch (err) {
    if (err.code !== 'ENOENT') {
      throw err;
    }
  }
}

function resolveUploadPath(filename) {
  const safeName = path.basename(filename);
  const resolved = path.resolve(config.uploadDir, safeName);
  const uploadRoot = path.resolve(config.uploadDir);
  if (!resolved.startsWith(uploadRoot + path.sep)) {
    throw new AppError(400, 'Invalid image path');
  }
  return resolved;
}

module.exports = {
  MAX_IMAGE_SIZE,
  ALLOWED_MIME_TYPES,
  uploadSingleImage,
  uploadSingleAvatar,
  verifyImageMagicBytes,
  safeUnlink,
  resolveUploadPath,
};
