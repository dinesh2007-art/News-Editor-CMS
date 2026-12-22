const bcrypt = require('bcrypt');
const { User } = require('../../server/models/User');
const { signToken } = require('../../server/middleware/auth');

async function createUserWithToken({
  name = 'Test User',
  email = `user-${Date.now()}-${Math.random().toString(16).slice(2)}@example.com`,
  password = 'Password123!',
  role = 'reader',
} = {}) {
  const passwordHash = await bcrypt.hash(password, 4);
  const user = await User.create({ name, email, passwordHash, role });
  const token = signToken(user);
  return { user, token, password };
}

module.exports = { createUserWithToken };
