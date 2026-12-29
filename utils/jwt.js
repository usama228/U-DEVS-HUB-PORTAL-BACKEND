const jwt = require('jsonwebtoken');
const ApiError = require('./ApiError');

const secret = () => {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is missing in .env');
  return process.env.JWT_SECRET;
};

// Claims from the spec: sub, role, tokenVersion. Lives 15 minutes.
exports.signAccessToken = (user) =>
  jwt.sign({ role: user.role, tokenVersion: user.tokenVersion }, secret(), {
    subject: user.id,
    expiresIn: '15m',
    algorithm: 'HS256',
  });

exports.verifyAccessToken = (token) => {
  try {
    return jwt.verify(token, secret(), { algorithms: ['HS256'] });
  } catch (err) {
    if (err.name === 'TokenExpiredError') throw new ApiError(401, 'TOKEN_EXPIRED', 'Token expired');
    throw new ApiError(401, 'UNAUTHORIZED', 'Invalid token');
  }
};
