const ApiError = require('../utils/ApiError');

// authorize('admin', 'hr') lets only those roles through.
module.exports = (...roles) => (req, res, next) =>
  roles.includes(req.user.role)
    ? next()
    : next(new ApiError(403, 'FORBIDDEN', 'You do not have permission to do this'));
