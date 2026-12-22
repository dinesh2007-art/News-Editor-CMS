const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');
const { idParamsSchema } = require('../utils/schemas');
const tagController = require('../controllers/tagController');

const router = express.Router();

const tagBodySchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(60),
});

router.get('/', tagController.listTags);
router.get('/:id', validate(idParamsSchema, 'params'), tagController.getTag);

router.post(
  '/',
  authenticate,
  authorize('editor'),
  validate(tagBodySchema),
  tagController.createTag
);
router.patch(
  '/:id',
  authenticate,
  authorize('editor'),
  validate(idParamsSchema, 'params'),
  validate(tagBodySchema),
  tagController.updateTag
);
router.delete(
  '/:id',
  authenticate,
  authorize('editor'),
  validate(idParamsSchema, 'params'),
  tagController.deleteTag
);

module.exports = router;
