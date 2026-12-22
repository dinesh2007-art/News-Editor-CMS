const mongoose = require('mongoose');
const crypto = require('crypto');
const fs = require('fs');
const { Article } = require('../models/Article');
const ArticleRevision = require('../models/ArticleRevision');
const ArticleView = require('../models/ArticleView');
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

function getArticlePopulate(user) {
  const userSelect =
    user && (user.role === 'editor' || user.role === 'reporter')
      ? 'name email role'
      : 'name';

  return [
    { path: 'author', select: userSelect },
    { path: 'section', select: 'name slug' },
    { path: 'tags', select: 'name slug' },
    { path: 'reviewedBy', select: userSelect },
  ];
}

function sanitizeUserRef(ref, currentUser) {
  if (!ref || typeof ref !== 'object') return ref;
  if (currentUser && currentUser.role === 'editor') return ref;
  const refId = ref._id ? ref._id.toString() : '';
  const currentId = currentUser && currentUser._id ? currentUser._id.toString() : '';
  if (currentUser && currentUser.role === 'reporter' && refId && refId === currentId) {
    return ref;
  }
  const copy = Object.assign({}, ref);
  delete copy.email;
  return copy;
}

function serializeArticle(articleDoc, user) {
  const obj = typeof articleDoc.toObject === 'function' ? articleDoc.toObject() : Object.assign({}, articleDoc);
  if (obj.author) {
    obj.author = sanitizeUserRef(obj.author, user);
  }
  if (obj.reviewedBy) {
    obj.reviewedBy = sanitizeUserRef(obj.reviewedBy, user);
  }
  return obj;
}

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

async function runPublishHook() {
  if (typeof onPublishHook !== 'function') {
    return true;
  }
  try {
    await onPublishHook();
    return true;
  } catch (err) {
    console.error('Failed to regenerate RSS feed after publish:', err);
    return false;
  }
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
    Article.find(filter).populate(getArticlePopulate(req.user)).sort(sortSpec).skip(skip).limit(limit),
    Article.countDocuments(filter),
  ]);

  res.status(200).json({
    data: articles.map((a) => serializeArticle(a, req.user)),
    pagination: buildPagination(page, limit, total),
  });
});

function buildViewerKey(req) {
  if (req.user && req.user._id) {
    return `user:${req.user._id.toString()}`;
  }
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  const ua = req.headers['user-agent'] || '';
  const hash = crypto.createHash('sha256').update(`${ip}|${ua}`).digest('hex');
  return `guest:${hash}`;
}

async function recordUniqueView(articleId, viewerKey) {
  try {
    const result = await ArticleView.updateOne(
      { article: articleId, viewerKey },
      { $setOnInsert: { article: articleId, viewerKey } },
      { upsert: true }
    );
    return result.upsertedCount > 0;
  } catch (err) {
    if (err.code === 11000) {
      return false;
    }
    throw err;
  }
}

const getArticle = asyncHandler(async (req, res) => {
  const existing = await Article.findById(req.params.id);
  if (!existing || !canViewArticle(existing, req.user)) {
    throw new AppError(404, 'Article not found');
  }

  let article = existing;
  if (existing.status === 'published') {
    const isNewView = await recordUniqueView(existing._id, buildViewerKey(req));
    if (isNewView) {
      article = await Article.findByIdAndUpdate(
        existing._id,
        { $inc: { views: 1 } },
        { new: true }
      );
    }
  }

  await article.populate(getArticlePopulate(req.user));
  res.status(200).json({ article: serializeArticle(article, req.user) });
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
  await article.populate(getArticlePopulate(req.user));

  res.status(201).json({ article: serializeArticle(article, req.user) });
});

const updateArticle = asyncHandler(async (req, res) => {
  const article = await Article.findById(req.params.id);
  if (!article) {
    throw new AppError(404, 'Article not found');
  }

  if (req.user.role !== 'editor') {
    if (!isArticleOwner(article, req.user)) {
      throw new AppError(403, 'You can only edit your own articles');
    }
    assertEditable(article.status);
  }

  const uniqueTags = await verifyTaxonomyRefs({
    sectionId: req.body.section,
    tagIds: req.body.tags,
  });

  let hasChanged = false;

  if (req.body.headline !== undefined && req.body.headline !== article.headline) {
    article.headline = req.body.headline;
    hasChanged = true;
  }
  if (req.body.body !== undefined && req.body.body !== article.body) {
    article.body = req.body.body;
    hasChanged = true;
  }
  if (
    req.body.section !== undefined &&
    req.body.section.toString() !== article.section.toString()
  ) {
    article.section = req.body.section;
    hasChanged = true;
  }
  if (uniqueTags !== undefined) {
    const existingTags = [...new Set((article.tags || []).map(String))].sort();
    const incomingTags = [...new Set(uniqueTags.map(String))].sort();
    const tagsDiffer =
      existingTags.length !== incomingTags.length ||
      existingTags.some((id, idx) => id !== incomingTags[idx]);
    if (tagsDiffer) {
      article.tags = incomingTags;
      hasChanged = true;
    }
  }

  let feedUpdated;
  if (hasChanged) {
    article.currentVersion += 1;
    await article.save();
    await saveRevision(article, req.user._id);
    if (article.status === 'published') {
      feedUpdated = await runPublishHook();
    }
  }

  await article.populate(getArticlePopulate(req.user));
  const response = { article: serializeArticle(article, req.user) };
  if (feedUpdated !== undefined) {
    response.feedUpdated = feedUpdated;
  }
  res.status(200).json(response);
});

const submitArticle = asyncHandler(async (req, res) => {
  const article = await Article.findOneAndUpdate(
    {
      _id: req.params.id,
      author: req.user._id,
      status: { $in: ['draft', 'returned'] },
    },
    { $set: { status: 'submitted' } },
    { new: true }
  );

  if (!article) {
    const existing = await Article.findById(req.params.id).select('author status');
    if (!existing) {
      throw new AppError(404, 'Article not found');
    }
    if (!isArticleOwner(existing, req.user)) {
      throw new AppError(403, 'You can only submit your own articles');
    }
    assertTransition(existing.status, 'submitted');
    throw new AppError(409, 'Invalid workflow transition');
  }

  await article.populate(getArticlePopulate(req.user));
  res.status(200).json({ article: serializeArticle(article, req.user) });
});

const publishArticle = asyncHandler(async (req, res) => {
  const existing = await Article.findById(req.params.id)
    .populate({ path: 'author', select: 'role' })
    .select('status author');
  if (!existing) {
    throw new AppError(404, 'Article not found');
  }

  const authorRole = existing.author && existing.author.role ? existing.author.role : null;
  assertTransition(existing.status, 'published', {
    actorRole: req.user.role,
    authorRole,
  });

  const filter =
    existing.status === 'draft' && authorRole === 'editor'
      ? { _id: req.params.id, status: 'draft', author: existing.author._id }
      : { _id: req.params.id, status: 'submitted' };

  const article = await Article.findOneAndUpdate(
    filter,
    {
      $set: {
        status: 'published',
        publishedAt: new Date(),
        reviewedBy: req.user._id,
        returnNote: null,
      },
    },
    { new: true }
  );

  if (!article) {
    const latest = await Article.findById(req.params.id)
      .populate({ path: 'author', select: 'role' })
      .select('status author');
    if (!latest) {
      throw new AppError(404, 'Article not found');
    }
    const latestAuthorRole = latest.author && latest.author.role ? latest.author.role : null;
    assertTransition(latest.status, 'published', {
      actorRole: req.user.role,
      authorRole: latestAuthorRole,
    });
    throw new AppError(409, 'Invalid workflow transition');
  }

  const feedUpdated = await runPublishHook();

  await article.populate(getArticlePopulate(req.user));
  res.status(200).json({ article: serializeArticle(article, req.user), feedUpdated });
});

const returnArticle = asyncHandler(async (req, res) => {
  const article = await Article.findOneAndUpdate(
    { _id: req.params.id, status: 'submitted' },
    {
      $set: {
        status: 'returned',
        returnNote: req.body.note,
        reviewedBy: req.user._id,
      },
    },
    { new: true }
  );

  if (!article) {
    const existing = await Article.findById(req.params.id).select('status');
    if (!existing) {
      throw new AppError(404, 'Article not found');
    }
    assertTransition(existing.status, 'returned');
    throw new AppError(409, 'Invalid workflow transition');
  }

  await article.populate(getArticlePopulate(req.user));
  res.status(200).json({ article: serializeArticle(article, req.user) });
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
  if (req.user.role !== 'editor') {
    if (!isArticleOwner(article, req.user)) {
      throw new AppError(403, 'You can only upload images to your own articles');
    }
    assertEditable(article.status);
  }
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

  article.image = {
    filename: req.file.filename,
    mimeType: req.file.mimetype,
    size: req.file.size,
  };
  article.currentVersion += 1;
  await article.save();

  await saveRevision(article, req.user._id);

  // Previous image files are kept on disk because older revisions reference them.

  let feedUpdated;
  if (article.status === 'published') {
    feedUpdated = await runPublishHook();
  }

  await article.populate(getArticlePopulate(req.user));
  const response = { article: serializeArticle(article, req.user) };
  if (feedUpdated !== undefined) {
    response.feedUpdated = feedUpdated;
  }
  res.status(200).json(response);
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
