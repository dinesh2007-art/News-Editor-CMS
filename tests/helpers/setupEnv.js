const os = require('os');
const path = require('path');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'test-jwt-secret-key-for-jest-runs-at-least-32-chars';
process.env.BCRYPT_ROUNDS = '4';
process.env.UPLOAD_DIR = path.join(os.tmpdir(), 'news-editor-jest-uploads');
process.env.FEED_PATH = path.join(os.tmpdir(), 'news-editor-jest-feed', 'feed.xml');
