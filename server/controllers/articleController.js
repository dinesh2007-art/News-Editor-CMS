const mongoose = require('mongoose');
const fs = require('fs');
const { Article } = require('../models/Article');
const ArticleRevision = require('../models/ArticleRevision');
const Section = require('../models/Section');
const Tag = require('../models/Tag');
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
const {
  assertEditable,
  assertTransition,
  canViewArticle,
  isArticleOwner,
  buildVisibilityFilter,
} = require('../services/workflow');

const ARTICLE_POPULATE = [
  { path: 'author', select: 'name email role' },
  { path: 'section', select: 'name slug' },
  { path: 'tags', select: 'name slug' },
  { path: 'reviewedBy', select: 'name email role' },
];

async function verifyTaxonomyRefs({ sectionId, tagIds }) {
  if (sectionId !== undefined) {
    const section = await Section.findById(sectionId).select('_id');
    if (!section) {
      throw new AppError(400, 'Referenced section does not exist');
    }
  }
  if (tagIds !== undefined && tagIds.length > 0) {
    const uniqueTagIds = [...new Set(tagIds.map(String))];
    const count = await Tag.countDocuments({ _id: { $in: uniqueTagIds } });
    if (count !== uniqueTagIds.length) {
      throw new AppError(400, 'One or more referenced tags do not exist');
    }
    return uniqueTagIds;
  }
  return tagIds;
}

async function resolveTaxonomyFilter(Model, value) {
  if (mongoose.isValidObjectId(value) && /^[0-9a-fA-F]{24}$/.test(value)) {
    return value;
  }
  const doc = await Model.findOne({ slug: value.toLowerCase() }).select('_id');
  return doc ? doc._id : null;
}

async function saveRevision(article, editedBy) {
  return ArticleRevision.create({
    article: article._id,
    version: article.currentVersion,
    headline: article.headline,
    body: article.body,
    section: article.section,
    tags: article.tags,
    image: article.image || null,
    editedBy,
  });
}

let onPublishHook = null;
function setOnPublishHook(fn) {
  onPublishHook = fn;
}

const listArticles = asyncHandler(async (req, res) => {
  const { q, section, tag, author, status, publishedFrom, publishedTo, sort, order, page, limit } =
    req.query;

  const conditions = [];
  const visibility = buildVisibilityFilter(req.user);
  if (Object.keys(visibility).length > 0) {
    conditions.push(visibility);
  }

  if (status) {
    conditions.push({ status });
  }

  if (q) {
    const pattern = new RegExp(escapeRegex(q), 'i');
    conditions.push({
      $or: [{ headline: pattern }, { body: pattern }],
    });
  }

  if (section) {
    const sectionId = await resolveTaxonomyFilter(Section, section);
    if (!sectionId) {
      return res.status(200).json({
        data: [],
        pagination: buildPagination(page, limit, 0),
      });
    }
    conditions.push({ section: sectionId });
  }

  if (tag) {
    const tagId = await resolveTaxonomyFilter(Tag, tag);
    if (!tagId) {
      return res.status(200).json({
        data: [],
        pagination: buildPagination(page, limit, 0),
      });
    }
    conditions.push({ tags: tagId });
  }

  if (author) {
    conditions.push({ author });
  }

  if (publishedFrom || publishedTo) {
    const range = {};
    if (publishedFrom) range.$gte = publishedFrom;
    if (publishedTo) range.$lte = publishedTo;
    conditions.push({ publishedAt: range });
  }

  const filter = conditions.length > 0 ? { $and: conditions } : {};
  const sortDirection = order === 'asc' ? 1 : -1;
  const sortSpec = { [sort]: sortDirection, _id: -1 };
  const skip = (page - 1) * limit;

  const [articles, total] = await Promise.all([
    Article.find(filter).populate(ARTICLE_POPULATE).sort(sortSpec).skip(skip).limit(limit),
    Article.countDocuments(filter),
  ]);

  res.status(200).json({
    data: articles,
    pagination: buildPagination(page, limit, total),
  });
});

const getArticle = asyncHandler(async (req, res) => {
  const existing = await Article.findById(req.params.id);
  if (!existing || !canViewArticle(existing, req.user)) {
    throw new AppError(404, 'Article not found');
  }

  let article = existing;
  if (existing.status === 'published') {
    article = await Article.findByIdAndUpdate(
      existing._id,
      { $inc: { views: 1 } },
      { new: true }
    );
  }

  await article.populate(ARTICLE_POPULATE);
  res.status(200).json({ article });
});

const createArticle = asyncHandler(async (req, res) => {
  const { headline, body, section, tags = [] } = req.body;
  const uniqueTags = await verifyTaxonomyRefs({ sectionId: section, tagIds: tags });

  const article = await Article.create({
    headline,
    body,
    section,
    tags: uniqueTags || [],
    author: req.user._id,
    status: 'draft',
    currentVersion: 1,
  });

  await saveRevision(article, req.user._id);
  await article.populate(ARTICLE_POPULATE);

  res.status(201).json({ article });
});

const updateArticle = asyncHandler(async (req, res) => {
  const article = await Article.findById(req.params.id);
  if (!article) {
    throw new AppError(404, 'Article not found');
  }

  if (!isArticleOwner(article, req.user)) {
    throw new AppError(403, 'You can only edit your own articles');
  }

  assertEditable(article.status);

  const uniqueTags = await verifyTaxonomyRefs({
    sectionId: req.body.section,
    tagIds: req.body.tags,
  });

  if (req.body.headline !== undefined) article.headline = req.body.headline;
  if (req.body.body !== undefined) article.body = req.body.body;
  if (req.body.section !== undefined) article.section = req.body.section;
  if (uniqueTags !== undefined) article.tags = uniqueTags;

  article.currentVersion += 1;
  await article.save();

  await saveRevision(article, req.user._id);
  await article.populate(ARTICLE_POPULATE);

  res.status(200).json({ article });
});

const submitArticle = asyncHandler(async (req, res) => {
  const article = await Article.findById(req.params.id);
  if (!article) {
    throw new AppError(404, 'Article not found');
  }

  if (!isArticleOwner(article, req.user)) {
    throw new AppError(403, 'You can only submit your own articles');
  }

  assertTransition(article.status, 'submitted');

  article.status = 'submitted';
  await article.save();
  await article.populate(ARTICLE_POPULATE);

  res.status(200).json({ article });
});

const publishArticle = asyncHandler(async (req, res) => {
  const article = await Article.findById(req.params.id);
  if (!article) {
    throw new AppError(404, 'Article not found');
  }

  assertTransition(article.status, 'published');

  article.status = 'published';
  article.publishedAt = new Date();
  article.reviewedBy = req.user._id;
  article.returnNote = null;
  await article.save();

  if (typeof onPublishHook === 'function') {
    await onPublishHook();
  }

  await article.populate(ARTICLE_POPULATE);
  res.status(200).json({ article });
});

const returnArticle = asyncHandler(async (req, res) => {
  const article = await Article.findById(req.params.id);
  if (!article) {
    throw new AppError(404, 'Article not found');
  }

  assertTransition(article.status, 'returned');

  article.status = 'returned';
  article.returnNote = req.body.note;
  article.reviewedBy = req.user._id;
  await article.save();

  await article.populate(ARTICLE_POPULATE);
  res.status(200).json({ article });
});

const getArticleRevisions = asyncHandler(async (req, res) => {
  const article = await Article.findById(req.params.id).select('author status');
  if (!article) {
    throw new AppError(404, 'Article not found');
  }

  const allowed =
    req.user.role === 'editor' ||
    (req.user.role === 'reporter' && isArticleOwner(article, req.user));
  if (!allowed) {
    throw new AppError(403, 'Forbidden: cannot view revisions for this article');
  }

  const revisions = await ArticleRevision.find({ article: article._id })
    .populate([
      { path: 'editedBy', select: 'name email role' },
      { path: 'section', select: 'name slug' },
      { path: 'tags', select: 'name slug' },
    ])
    .sort({ version: -1 });

  res.status(200).json({ data: revisions });
});

const assertArticleImageEditable = asyncHandler(async (req, _res, next) => {
  const article = await Article.findById(req.params.id);
  if (!article) {
    throw new AppError(404, 'Article not found');
  }
  if (!isArticleOwner(article, req.user)) {
    throw new AppError(403, 'You can only upload images to your own articles');
  }
  assertEditable(article.status);
  req.article = article;
  next();
});

const uploadArticleImage = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new AppError(400, 'Image file is required (field name: image)');
  }

  const isValidSignature = verifyImageMagicBytes(req.file.path, req.file.mimetype);
  if (!isValidSignature) {
    safeUnlink(req.file.path);
    throw new AppError(400, 'Uploaded file content does not match declared image type');
  }

  const article = req.article;
  const previousImage = article.image ? article.image.filename : null;

  article.image = {
    filename: req.file.filename,
    mimeType: req.file.mimetype,
    size: req.file.size,
  };
  article.currentVersion += 1;
  await article.save();

  await saveRevision(article, req.user._id);

  // Keep previous files only if referenced? We remove replaced files only if no revision uses them,
  // or keep revisions' historical image metadata clean — let's remove unreferenced old file?
  // Wait: if we keep revision snapshots referencing old images, do NOT delete previousImage while revisions exist.
  void previousImage;

  await article.populate(ARTICLE_POPULATE);
  res.status(200).json({ article });
});

const getArticleImage = asyncHandler(async (req, res, next) => {
  const article = await Article.findById(req.params.id).select('status author image');
  if (!article || !canViewArticle(article, req.user)) {
    throw new AppError(404, 'Article not found');
  }
  if (!article.image || !article.image.filename) {
    throw new AppError(404, 'Article has no image');
  }

  const filePath = resolveUploadPath(article.image.filename);
  if (!fs.existsSync(filePath)) {
    throw new AppError(404, 'Image file not found on disk');
  }

  res.setHeader('Content-Type', article.image.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const stream = fs.createReadStream(filePath);
  stream.on('error', next);
  stream.pipe(res);
});

const listPublishedAuthors = asyncHandler(async (_req, res) => {
  const authorIds = await Article.distinct('author', { status: 'published' });
  const authors = await User.find({ _id: { $in: authorIds } })
    .select('_id name')
    .sort({ name: 1 })
    .lean();

  res.status(200).json({ data: authors });
});

module.exports = {
  listArticles,
  getArticle,
  listPublishedAuthors,
  createArticle,
  updateArticle,
  submitArticle,
  publishArticle,
  returnArticle,
  getArticleRevisions,
  assertArticleImageEditable,
  uploadArticleImage,
  getArticleImage,
  saveRevision,
  setOnPublishHook,
};
