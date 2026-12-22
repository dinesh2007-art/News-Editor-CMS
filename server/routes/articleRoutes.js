const express = require('express');
const { z } = require('zod');
const validate = require('../middleware/validate');
const { authenticate, optionalAuth, authorize } = require('../middleware/auth');
const { uploadSingleImage } = require('../middleware/upload');
const { ARTICLE_STATUSES } = require('../models/Article');
const { objectIdSchema, idParamsSchema } = require('../utils/schemas');
const articleController = require('../controllers/articleController');
const commentController = require('../controllers/commentController');

const router = express.Router();

const DATE_ONLY_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const dateParamSchema = z
  .string()
  .refine((val) => !Number.isNaN(Date.parse(val)), 'Must be a valid date')
  .transform((val) => new Date(val));

const publishedToSchema = z
  .string()
  .refine((val) => !Number.isNaN(Date.parse(val)), 'Must be a valid date')
  .transform((val) =>
    DATE_ONLY_REGEX.test(val) ? new Date(`${val}T23:59:59.999Z`) : new Date(val)
  );

const listArticlesQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(200).optional(),
    section: z.string().trim().min(1).max(80).optional(),
    tag: z.string().trim().min(1).max(60).optional(),
    author: objectIdSchema.optional(),
    status: z.enum(ARTICLE_STATUSES).optional(),
    publishedFrom: dateParamSchema.optional(),
    publishedTo: publishedToSchema.optional(),
    sort: z.enum(['publishedAt', 'views']).default('publishedAt'),
    order: z.enum(['asc', 'desc']).default('desc'),
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(10),
  })
  .refine(
    (data) => {
      if (data.publishedFrom && data.publishedTo) {
        return data.publishedFrom <= data.publishedTo;
      }
      return true;
    },
    { message: 'publishedFrom must be earlier than or equal to publishedTo' }
  );

const createArticleSchema = z.object({
  headline: z.string().trim().min(1, 'Headline is required').max(250),
  body: z.string().trim().min(1, 'Body is required'),
  section: objectIdSchema,
  tags: z.array(objectIdSchema).max(20).optional().default([]),
});

const updateArticleSchema = z
  .object({
    headline: z.string().trim().min(1).max(250).optional(),
    body: z.string().trim().min(1).optional(),
    section: objectIdSchema.optional(),
    tags: z.array(objectIdSchema).max(20).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field is required to update',
  });

const returnArticleSchema = z.object({
  note: z.string().trim().min(1, 'Return note is required').max(1000),
});

const listCommentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const createCommentSchema = z.object({
  body: z.string().trim().min(1, 'Comment body is required').max(2000),
});

router.get(
  '/',
  optionalAuth,
  validate(listArticlesQuerySchema, 'query'),
  articleController.listArticles
);
router.get(
  '/:id',
  optionalAuth,
  validate(idParamsSchema, 'params'),
  articleController.getArticle
);

router.post(
  '/',
  authenticate,
  authorize('reporter', 'editor'),
  validate(createArticleSchema),
  articleController.createArticle
);
router.patch(
  '/:id',
  authenticate,
  authorize('reporter', 'editor'),
  validate(idParamsSchema, 'params'),
  validate(updateArticleSchema),
  articleController.updateArticle
);

router.post(
  '/:id/submit',
  authenticate,
  authorize('reporter'),
  validate(idParamsSchema, 'params'),
  articleController.submitArticle
);
router.post(
  '/:id/publish',
  authenticate,
  authorize('editor'),
  validate(idParamsSchema, 'params'),
  articleController.publishArticle
);
router.post(
  '/:id/return',
  authenticate,
  authorize('editor'),
  validate(idParamsSchema, 'params'),
  validate(returnArticleSchema),
  articleController.returnArticle
);

router.get(
  '/:id/revisions',
  authenticate,
  authorize('reporter', 'editor'),
  validate(idParamsSchema, 'params'),
  articleController.getArticleRevisions
);

router.put(
  '/:id/image',
  authenticate,
  authorize('reporter', 'editor'),
  validate(idParamsSchema, 'params'),
  articleController.assertArticleImageEditable,
  uploadSingleImage,
  articleController.uploadArticleImage
);
router.get(
  '/:id/image',
  optionalAuth,
  validate(idParamsSchema, 'params'),
  articleController.getArticleImage
);

router.get(
  '/:id/comments',
  optionalAuth,
  validate(idParamsSchema, 'params'),
  validate(listCommentsQuerySchema, 'query'),
  commentController.listComments
);
router.post(
  '/:id/comments',
  authenticate,
  validate(idParamsSchema, 'params'),
  validate(createCommentSchema),
  commentController.createComment
);

module.exports = router;
