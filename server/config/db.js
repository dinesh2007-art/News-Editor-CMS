const mongoose = require('mongoose');
const config = require('./env');

async function connectDB(uri = config.mongodbUri) {
  if (!uri) {
    throw new Error('Missing required environment variable: MONGODB_URI');
  }
  await mongoose.connect(uri);
  return mongoose.connection;
}

async function disconnectDB() {
  await mongoose.disconnect();
}

module.exports = { connectDB, disconnectDB };
