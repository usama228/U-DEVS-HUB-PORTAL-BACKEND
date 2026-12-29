const asyncHandler = require('express-async-handler');
const User = require('../models/userModel');
const ApiError = require('../utils/ApiError');
const { verifyAccessToken } = require('../utils/jwt');

// Verify the JWT, load the user, check status and tokenVersion (spec section 6).
module.exports = asyncHandler(async (req, res, next) => {
  const [scheme, token] = (req.headers.authorization || '').split(' ');
  if (scheme !== 'Bearer' || !token) throw new ApiError(401, 'UNAUTHORIZED', 'Missing token');

  const payload = verifyAccessToken(token);
  const user = await User.findByPk(payload.sub); // soft-deleted users are not found
  if (!user || !user.isActive()) throw new ApiError(401, 'UNAUTHORIZED', 'Account not available');

  // Password reset or deactivation bumps tokenVersion, which kills old tokens.
  if (user.tokenVersion !== payload.tokenVersion) {
    throw new ApiError(401, 'TOKEN_EXPIRED', 'Session expired, please log in again');
  }

  req.user = user;
  next();
});
