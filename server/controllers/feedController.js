const fs = require('fs');
const config = require('../config/env');
const asyncHandler = require('../utils/asyncHandler');
const { generateFeedFile } = require('../services/feedService');

const generateFeed = asyncHandler(async (_req, res) => {
  const result = await generateFeedFile(config.feedPath);
  res.status(200).json({
    message: 'RSS feed generated',
    itemCount: result.itemCount,
  });
});

const getFeed = asyncHandler(async (_req, res, next) => {
  if (!fs.existsSync(config.feedPath)) {
    await generateFeedFile(config.feedPath);
  }

  res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
  const readStream = fs.createReadStream(config.feedPath);
  readStream.on('error', next);
  readStream.pipe(res);
});

module.exports = { generateFeed, getFeed };
