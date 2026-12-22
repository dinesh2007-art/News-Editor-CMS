const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

function requireEnv(name) {
  const value = process.env[name];
  if (!value || value.trim() === '') {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

const jwtSecret = requireEnv('JWT_SECRET');
if (jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters long');
}

const config = {
  port: Number(process.env.PORT) || 3000,
  nodeEnv: process.env.NODE_ENV || 'development',
  mongodbUri: process.env.MONGODB_URI || '',
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  bcryptRounds: Number(process.env.BCRYPT_ROUNDS) || 10,
  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR || 'uploads'),
  feedPath: path.resolve(process.cwd(), process.env.FEED_PATH || 'feeds/feed.xml'),
  siteUrl: process.env.SITE_URL || 'http://localhost:3000',
  siteTitle: process.env.SITE_TITLE || 'News Editor CMS',
  siteDescription: process.env.SITE_DESCRIPTION || 'Published news articles feed',
  seedEditor: {
    name: process.env.SEED_EDITOR_NAME || '',
    email: process.env.SEED_EDITOR_EMAIL || '',
    password: process.env.SEED_EDITOR_PASSWORD || '',
  },
  seedReporter: {
    name: process.env.SEED_REPORTER_NAME || '',
    email: process.env.SEED_REPORTER_EMAIL || '',
    password: process.env.SEED_REPORTER_PASSWORD || '',
  },
};

module.exports = config;
