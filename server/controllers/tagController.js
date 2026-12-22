const Tag = require('../models/Tag');
const { Article } = require('../models/Article');
const { AppError } = require('../middleware/errorHandler');
const asyncHandler = require('../utils/asyncHandler');
const slugify = require('../utils/slugify');

const listTags = asyncHandler(async (_req, res) => {
  const tags = await Tag.find().sort({ name: 1 });
  res.status(200).json({ data: tags });
});

const getTag = asyncHandler(async (req, res) => {
  const tag = await Tag.findById(req.params.id);
  if (!tag) {
    throw new AppError(404, 'Tag not found');
  }
  res.status(200).json({ tag });
});

const createTag = asyncHandler(async (req, res) => {
  const { name } = req.body;
  const slug = slugify(name);
  if (!slug) {
    throw new AppError(400, 'Tag name must contain alphanumeric characters');
  }

  const tag = await Tag.create({ name, slug });
  res.status(201).json({ tag });
});

const updateTag = asyncHandler(async (req, res) => {
  const slug = slugify(req.body.name);
  if (!slug) {
    throw new AppError(400, 'Tag name must contain alphanumeric characters');
  }

  const tag = await Tag.findByIdAndUpdate(
    req.params.id,
    { name: req.body.name, slug },
    { new: true, runValidators: true }
  );
  if (!tag) {
    throw new AppError(404, 'Tag not found');
  }
  res.status(200).json({ tag });
});

const deleteTag = asyncHandler(async (req, res) => {
  const tag = await Tag.findById(req.params.id);
  if (!tag) {
    throw new AppError(404, 'Tag not found');
  }
  const inUse = await Article.exists({ tags: tag._id });
  if (inUse) {
    throw new AppError(409, 'Cannot delete tag while articles still reference it');
  }
  await tag.deleteOne();
  res.status(204).send();
});

module.exports = {
  listTags,
  getTag,
  createTag,
  updateTag,
  deleteTag,
};
