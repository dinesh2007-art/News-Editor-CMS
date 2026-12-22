const { AppError } = require('../middleware/errorHandler');

const EDITABLE_STATUSES = new Set(['draft', 'returned']);

const ALLOWED_TRANSITIONS = Object.freeze({
  draft: new Set(['submitted', 'published']),
  submitted: new Set(['published', 'returned']),
  returned: new Set(['submitted']),
  published: new Set([]),
});

function assertEditable(status) {
  if (status === 'published') {
    throw new AppError(409, 'Published articles cannot be edited directly');
  }
  if (!EDITABLE_STATUSES.has(status)) {
    throw new AppError(409, `Article cannot be edited while in '${status}' status`);
  }
}

function assertTransition(fromStatus, toStatus, { actorRole, authorRole } = {}) {
  const allowed = ALLOWED_TRANSITIONS[fromStatus];
  if (!allowed || !allowed.has(toStatus)) {
    throw new AppError(
      409,
      `Invalid workflow transition from '${fromStatus}' to '${toStatus}'`
    );
  }
  if (
    fromStatus === 'draft' &&
    toStatus === 'published' &&
    (actorRole !== 'editor' || authorRole !== 'editor')
  ) {
    throw new AppError(409, 'Only editor-authored drafts can be published directly');
  }
}

function canViewArticle(article, user) {
  if (article.status === 'published') {
    return true;
  }
  if (!user) {
    return false;
  }
  if (user.role === 'editor') {
    return true;
  }
  const authorId = article.author && article.author._id
    ? article.author._id.toString()
    : article.author.toString();
  return user.role === 'reporter' && authorId === user._id.toString();
}

function isArticleOwner(article, user) {
  if (!user) return false;
  const authorId = article.author && article.author._id
    ? article.author._id.toString()
    : article.author.toString();
  return authorId === user._id.toString();
}

function buildVisibilityFilter(user) {
  if (!user || user.role === 'reader') {
    return { status: 'published' };
  }
  if (user.role === 'reporter') {
    return {
      $or: [{ status: 'published' }, { author: user._id }],
    };
  }
  // Editors see all articles.
  return {};
}

module.exports = {
  EDITABLE_STATUSES,
  ALLOWED_TRANSITIONS,
  assertEditable,
  assertTransition,
  canViewArticle,
  isArticleOwner,
  buildVisibilityFilter,
};
