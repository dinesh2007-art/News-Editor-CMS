const { connectDB, disconnectDB } = require('../config/db');
const { generateFeedFile } = require('../services/feedService');

connectDB()
  .then(() => generateFeedFile())
  .then(({ outputPath, itemCount }) => {
    console.log(`Generated RSS feed at ${outputPath} (${itemCount} published articles)`);
    return disconnectDB();
  })
  .catch((err) => {
    console.error('Feed generation failed:', err.message);
    disconnectDB().finally(() => process.exit(1));
  });
