// An error we throw on purpose. The errorHandler turns it into the spec's error format.
class ApiError extends Error {
  constructor(status, code, message, errors = []) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.errors = errors;
  }
}

module.exports = ApiError;
