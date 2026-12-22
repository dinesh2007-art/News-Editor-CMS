const bcrypt = require('bcrypt');
const config = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const { User } = require('../models/User');

async function seedEditor({
  name = config.seedEditor.name,
  email = config.seedEditor.email,
  password = config.seedEditor.password,
} = {}) {
  if (!name || !email || !password) {
    throw new Error(
      'Missing SEED_EDITOR_NAME, SEED_EDITOR_EMAIL, or SEED_EDITOR_PASSWORD environment variables'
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
    role: 'editor',
  });
  return { user, created: true };
}

if (require.main === module) {
  connectDB()
    .then(() => seedEditor())
    .then(({ user, created }) => {
      console.log(
        created
          ? `Seeded editor account: ${user.email}`
          : `Editor account already exists: ${user.email}`
      );
      return disconnectDB();
    })
    .catch((err) => {
      console.error('Seed failed:', err.message);
      disconnectDB().finally(() => process.exit(1));
    });
}

module.exports = { seedEditor };
