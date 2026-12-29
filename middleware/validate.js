const { validationResult } = require('express-validator');
const ApiError = require('../utils/ApiError');

// Put after a list of express-validator rules.
module.exports = (req, res, next) => {
  const result = validationResult(req);
  if (result.isEmpty()) return next();
  const errors = result.array().map((e) => ({ field: e.path, message: e.msg }));
  next(new ApiError(422, 'VALIDATION_ERROR', errors[0].message, errors));
};
