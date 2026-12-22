const bcrypt = require('bcrypt');
const config = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const { User } = require('../models/User');

async function seedReporter({
  name = config.seedReporter.name,
  email = config.seedReporter.email,
  password = config.seedReporter.password,
} = {}) {
  if (!name || !email || !password) {
    throw new Error(
      'Missing SEED_REPORTER_NAME, SEED_REPORTER_EMAIL, or SEED_REPORTER_PASSWORD environment variables'
    );
  }

  const normalizedEmail = email.trim().toLowerCase();
  const existing = await User.findOne({ email: normalizedEmail });
  if (existing) {
    return { user: existing, created: false };
  }

  const passwordHash = await bcrypt.hash(password, config.bcryptRounds);
  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    passwordHash,
    role: 'reporter',
  });
  return { user, created: true };
}

if (require.main === module) {
  connectDB()
    .then(() => seedReporter())
    .then(({ user, created }) => {
      console.log(
        created
          ? `Seeded reporter account: ${user.email}`
          : `Reporter account already exists: ${user.email}`
      );
      return disconnectDB();
    })
    .catch((err) => {
      console.error('Reporter seed failed:', err.message);
      disconnectDB().finally(() => process.exit(1));
    });
}

module.exports = { seedReporter };
