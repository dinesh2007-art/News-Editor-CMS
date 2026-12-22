const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, authorize } = require('../middleware/auth');
const { idParamsSchema } = require('../utils/schemas');
const sectionController = require('../controllers/sectionController');

const router = express.Router();

const createSectionSchema = z.object({
  name: z.string().trim().min(1, 'Name is required').max(80),
  description: z.string().trim().max(300).optional(),
});

const updateSectionSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(300).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field is required to update',
  });

router.get('/', sectionController.listSections);
router.get('/:id', validate(idParamsSchema, 'params'), sectionController.getSection);

router.post(
  '/',
  authenticate,
  authorize('editor'),
  validate(createSectionSchema),
  sectionController.createSection
);
router.patch(
  '/:id',
  authenticate,
  authorize('editor'),
  validate(idParamsSchema, 'params'),
  validate(updateSectionSchema),
  sectionController.updateSection
);
router.delete(
  '/:id',
  authenticate,
  authorize('editor'),
  validate(idParamsSchema, 'params'),
  sectionController.deleteSection
);

module.exports = router;
