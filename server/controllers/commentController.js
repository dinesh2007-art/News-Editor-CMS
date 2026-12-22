const Comment = require('../models/Comment');
const { Article } = require('../models/Article');
const { AppError } = require('../middleware/errorHandler');
const asyncHandler = require('../utils/asyncHandler');
const { buildPagination } = require('../utils/pagination');
const { canViewArticle } = require('../services/workflow');

const listComments = asyncHandler(async (req, res) => {
  const { page, limit } = req.query;
  const article = await Article.findById(req.params.id).select('status author');
  if (!article || article.status !== 'published') {
    if (!article || !canViewArticle(article, req.user)) {
      throw new AppError(404, 'Article not found');
    }
    throw new AppError(409, 'Comments are only available on published articles');
  }

  const skip = (page - 1) * limit;
  const [comments, total] = await Promise.all([
    Comment.find({ article: article._id })
      .populate({ path: 'author', select: 'name role' })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
    Comment.countDocuments({ article: article._id }),
  ]);

  res.status(200).json({
    data: comments,
    pagination: buildPagination(page, limit, total),
  });
});

const createComment = asyncHandler(async (req, res) => {
  const article = await Article.findById(req.params.id).select('status author');
  if (!article || !canViewArticle(article, req.user)) {
    throw new AppError(404, 'Article not found');
  }
  if (article.status !== 'published') {
    throw new AppError(409, 'Comments are only allowed on published articles');
  }

  const comment = await Comment.create({
    article: article._id,
    author: req.user._id,
    body: req.body.body,
  });
  await comment.populate({ path: 'author', select: 'name role' });

  res.status(201).json({ comment });
});

module.exports = { listComments, createComment };
