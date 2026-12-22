const mongoose = require('mongoose');

const ARTICLE_STATUSES = ['draft', 'submitted', 'returned', 'published'];

const imageSchema = new mongoose.Schema(
  {
    filename: { type: String, required: true },
    mimeType: { type: String, required: true },
    size: { type: Number, required: true },
  },
  { _id: false }
);

const articleSchema = new mongoose.Schema(
  {
    headline: {
      type: String,
      required: true,
      trim: true,
      maxlength: 250,
    },
    body: {
      type: String,
      required: true,
      trim: true,
    },
    section: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Section',
      required: true,
      index: true,
    },
    tags: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Tag',
      },
    ],
    author: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ARTICLE_STATUSES,
      default: 'draft',
      required: true,
      index: true,
    },
    returnNote: {
      type: String,
      default: null,
      trim: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    publishedAt: {
      type: Date,
      default: null,
      index: true,
    },
    views: {
      type: Number,
      default: 0,
      min: 0,
      index: true,
    },
    image: {
      type: imageSchema,
      default: null,
    },
    currentVersion: {
      type: Number,
      default: 1,
      min: 1,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

articleSchema.index({ status: 1, publishedAt: -1 });
articleSchema.index({ status: 1, views: -1 });
articleSchema.index({ tags: 1 });

const Article = mongoose.model('Article', articleSchema);

module.exports = { Article, ARTICLE_STATUSES };
