const Section = require('../models/Section');
const { Article } = require('../models/Article');
const { AppError } = require('../middleware/errorHandler');
const asyncHandler = require('../utils/asyncHandler');
const slugify = require('../utils/slugify');

const listSections = asyncHandler(async (_req, res) => {
  const sections = await Section.find().sort({ name: 1 });
  res.status(200).json({ data: sections });
});

const getSection = asyncHandler(async (req, res) => {
  const section = await Section.findById(req.params.id);
  if (!section) {
    throw new AppError(404, 'Section not found');
  }
  res.status(200).json({ section });
});

const createSection = asyncHandler(async (req, res) => {
  const { name, description } = req.body;
  const slug = slugify(name);
  if (!slug) {
    throw new AppError(400, 'Section name must contain alphanumeric characters');
  }

  const section = await Section.create({ name, slug, description: description || '' });
  res.status(201).json({ section });
});

const updateSection = asyncHandler(async (req, res) => {
  const updates = {};
  if (req.body.name !== undefined) {
    const slug = slugify(req.body.name);
    if (!slug) {
      throw new AppError(400, 'Section name must contain alphanumeric characters');
    }
    updates.name = req.body.name;
    updates.slug = slug;
  }
  if (req.body.description !== undefined) {
    updates.description = req.body.description;
  }

  const section = await Section.findByIdAndUpdate(req.params.id, updates, {
    new: true,
    runValidators: true,
  });
  if (!section) {
    throw new AppError(404, 'Section not found');
  }
  res.status(200).json({ section });
});

const deleteSection = asyncHandler(async (req, res) => {
  const section = await Section.findById(req.params.id);
  if (!section) {
    throw new AppError(404, 'Section not found');
  }
  const inUse = await Article.exists({ section: section._id });
  if (inUse) {
    throw new AppError(409, 'Cannot delete section while articles still reference it');
  }
  await section.deleteOne();
  res.status(204).send();
});

module.exports = {
  listSections,
  getSection,
  createSection,
  updateSection,
  deleteSection,
};
