const fs = require('fs');
const bcrypt = require('bcrypt');
const config = require('../config/env');
const { User } = require('../models/User');
const { AppError } = require('../middleware/errorHandler');
const {
  verifyImageMagicBytes,
  safeUnlink,
  resolveUploadPath,
} = require('../middleware/upload');
const asyncHandler = require('../utils/asyncHandler');
const escapeRegex = require('../utils/escapeRegex');
const { buildPagination } = require('../utils/pagination');

const updateMyProfile = asyncHandler(async (req, res) => {
  const updates = {};
  if (req.body.name !== undefined) {
    updates.name = req.body.name;
  }
  if (req.body.email !== undefined) {
    const normalizedEmail = req.body.email.toLowerCase();
    const existing = await User.findOne({
      email: normalizedEmail,
      _id: { $ne: req.user._id },
    });
    if (existing) {
      throw new AppError(409, 'Email is already in use');
    }
    updates.email = normalizedEmail;
  }

  const user = await User.findByIdAndUpdate(req.user._id, updates, {
    new: true,
    runValidators: true,
  });

  res.status(200).json({ user });
});

const changeMyPassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;

  const user = await User.findById(req.user._id).select('+passwordHash');
  if (!user) {
    throw new AppError(404, 'User not found');
  }

  const matches = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!matches) {
    throw new AppError(401, 'Current password is incorrect');
  }

  const sameAsOld = await bcrypt.compare(newPassword, user.passwordHash);
  if (sameAsOld) {
    throw new AppError(400, 'New password must be different from current password');
  }

  user.passwordHash = await bcrypt.hash(newPassword, config.bcryptRounds);
  await user.save();

  res.status(200).json({ message: 'Password updated successfully' });
});

const uploadMyAvatar = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new AppError(400, 'Avatar image file is required (field name: avatar)');
  }

  const valid = verifyImageMagicBytes(req.file.path, req.file.mimetype);
  if (!valid) {
    safeUnlink(req.file.path);
    throw new AppError(400, 'Uploaded file content does not match declared image type');
  }

  const user = await User.findById(req.user._id);
  const previousAvatar = user.avatar ? user.avatar.filename : null;

  user.avatar = {
    filename: req.file.filename,
    mimeType: req.file.mimetype,
    size: req.file.size,
  };
  await user.save();

  if (previousAvatar && previousAvatar !== req.file.filename) {
    safeUnlink(resolveUploadPath(previousAvatar));
  }

  res.status(200).json({ user });
});

const getMyAvatar = asyncHandler(async (req, res, next) => {
  const user = await User.findById(req.user._id).select('avatar');
  if (!user || !user.avatar || !user.avatar.filename) {
    throw new AppError(404, 'No profile photo uploaded');
  }

  const filePath = resolveUploadPath(user.avatar.filename);
  if (!fs.existsSync(filePath)) {
    throw new AppError(404, 'Profile photo not found on disk');
  }

  res.setHeader('Content-Type', user.avatar.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const stream = fs.createReadStream(filePath);
  stream.on('error', next);
  stream.pipe(res);
});

const listUsers = asyncHandler(async (req, res) => {
  const { q, page, limit } = req.query;
  const skip = (page - 1) * limit;

  const filter = {};
  if (q) {
    const pattern = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: pattern }, { email: pattern }];
  }

  const [users, total] = await Promise.all([
    User.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);

  res.status(200).json({
    data: users,
    pagination: buildPagination(page, limit, total),
  });
});

const assignRole = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { role } = req.body;

  if (req.user._id.toString() === id) {
    throw new AppError(409, 'Editors cannot change their own role');
  }

  const target = await User.findById(id);
  if (!target) {
    throw new AppError(404, 'User not found');
  }

  if (target.role === 'editor' && role !== 'editor') {
    const editorCount = await User.countDocuments({ role: 'editor' });
    if (editorCount <= 1) {
      throw new AppError(409, 'Cannot remove the last editor account');
    }
  }

  target.role = role;
  await target.save();

  res.status(200).json({ user: target });
});

module.exports = {
  updateMyProfile,
  changeMyPassword,
  uploadMyAvatar,
  getMyAvatar,
  listUsers,
  assignRole,
};
