const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');
const { uploadSingleAvatar } = require('../middleware/upload');
const { ROLES } = require('../models/User');
const { idParamsSchema, strongPasswordSchema } = require('../utils/schemas');
const userController = require('../controllers/userController');

const router = express.Router();

const updateProfileSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required').max(100).optional(),
    email: z.string().trim().email('Valid email is required').toLowerCase().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field is required to update',
  });

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: strongPasswordSchema,
    confirmPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'New passwords do not match',
  });

const listUsersQuerySchema = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const assignRoleSchema = z.object({
  role: z.enum(ROLES),
});

router.use(authenticate);

// Self-service profile routes (any authenticated user)
router.patch('/me', validate(updateProfileSchema), userController.updateMyProfile);
router.patch('/me/password', validate(changePasswordSchema), userController.changeMyPassword);
router.put('/me/avatar', uploadSingleAvatar, userController.uploadMyAvatar);
router.get('/me/avatar', userController.getMyAvatar);

// Editor-only user management routes
router.use(authorize('editor'));

router.get('/', validate(listUsersQuerySchema, 'query'), userController.listUsers);
router.patch(
  '/:id/role',
  validate(idParamsSchema, 'params'),
  validate(assignRoleSchema),
  userController.assignRole
);

module.exports = router;
