const jwt = require('jsonwebtoken');
const config = require('../config/env');
const { User } = require('../models/User');
const { AppError } = require('./errorHandler');
const asyncHandler = require('../utils/asyncHandler');

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header) return null;
  const parts = header.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer' || !parts[1]) {
    throw new AppError(401, 'Malformed Authorization header');
  }
  return parts[1];
}

async function resolveUserFromToken(token) {
  const payload = jwt.verify(token, config.jwtSecret);
  if (!payload || !payload.sub) {
    throw new AppError(401, 'Invalid token');
  }
  const user = await User.findById(payload.sub);
  if (!user) {
    throw new AppError(401, 'User no longer exists');
  }
  return user;
}

const authenticate = asyncHandler(async (req, res, next) => {
  const token = extractBearerToken(req);
  if (!token) {
    throw new AppError(401, 'Authentication required');
  }
  req.user = await resolveUserFromToken(token);
  next();
});

const optionalAuth = asyncHandler(async (req, res, next) => {
  const token = extractBearerToken(req);
  if (!token) {
    req.user = null;
    return next();
  }
  req.user = await resolveUserFromToken(token);
  next();
});

function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user) {
      return next(new AppError(401, 'Authentication required'));
    }
    if (!roles.includes(req.user.role)) {
      return next(new AppError(403, 'Forbidden: insufficient permissions'));
    }
    next();
  };
}

function signToken(user) {
  return jwt.sign({ sub: user._id.toString(), role: user.role }, config.jwtSecret, {
    expiresIn: config.jwtExpiresIn,
  });
}

module.exports = { authenticate, optionalAuth, authorize, signToken };
