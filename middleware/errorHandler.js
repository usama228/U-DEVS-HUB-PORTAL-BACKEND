const ApiError = require('../utils/ApiError');
const { removeUploadedFiles } = require('../utils/files');

// Every error ends up here and leaves in the spec format:
// { success: false, code, message, errors: [] }
module.exports = (err, req, res, next) => {
  removeUploadedFiles(req); // a failed request must not leave uploaded files behind

  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'An internal error occurred';
  let errors = [];

  if (err instanceof ApiError) {
    ({ status, code, message, errors } = err);
  } else if (err.name === 'SequelizeUniqueConstraintError') {
    status = 409;
    code = 'DUPLICATE';
    errors = err.errors.map((e) => ({ field: e.path, message: `${e.path} already exists` }));
    message = errors[0] ? errors[0].message : 'Duplicate value';
  } else if (err.name === 'SequelizeValidationError') {
    status = 422;
    code = 'VALIDATION_ERROR';
    errors = err.errors.map((e) => ({ field: e.path, message: e.message }));
    message = errors[0] ? errors[0].message : 'Validation failed';
  } else if (err.type === 'entity.parse.failed') {
    status = 400;
    code = 'INVALID_JSON';
    message = 'Request body is not valid JSON';
  } else if (err.type === 'entity.too.large') {
    status = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = 'Request body is too large';
  } else {
    console.error('Unexpected error:', err.stack); // never sent to the client
  }

  res.status(status).json({ success: false, code, message, errors });
};
