const mongoose = require('mongoose');

const articleViewSchema = new mongoose.Schema(
  {
    article: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Article',
      required: true,
      index: true,
    },
    viewerKey: {
      type: String,
      required: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
      immutable: true,
    },
  },
  {
    versionKey: false,
  }
);

articleViewSchema.index({ article: 1, viewerKey: 1 }, { unique: true });

const ArticleView = mongoose.model('ArticleView', articleViewSchema);

module.exports = ArticleView;
