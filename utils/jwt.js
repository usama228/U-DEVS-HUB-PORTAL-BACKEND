const jwt = require('jsonwebtoken');
const { jwtSecret } = require('../config/env');
const ApiError = require('./ApiError');

// Claims from the spec: sub, role, tokenVersion. Lives 15 minutes.
exports.signAccessToken = (user) =>
  jwt.sign({ role: user.role, tokenVersion: user.tokenVersion }, jwtSecret, {
    subject: user.id,
    expiresIn: '15m',
    algorithm: 'HS256',
  });

exports.verifyAccessToken = (token) => {
  try {
    return jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
  } catch (err) {
    if (err.name === 'TokenExpiredError') throw new ApiError(401, 'TOKEN_EXPIRED', 'Token expired');
    throw new ApiError(401, 'UNAUTHORIZED', 'Invalid token');
  }
};
