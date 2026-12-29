const asyncHandler = require('express-async-handler');
const userService = require('../services/userService');
const { sendSuccess } = require('../utils/response');

// Controllers stay thin: read the request, call the service, send the response.

exports.list = asyncHandler(async (req, res) => {
  const { items, meta } = await userService.listUsers(req.user, req.query);
  sendSuccess(res, { data: items, message: 'Users fetched', meta });
});

exports.get = asyncHandler(async (req, res) => {
  const user = await userService.getUser(req.user, req.params.id);
  sendSuccess(res, { data: user, message: 'User fetched' });
});

exports.create = asyncHandler(async (req, res) => {
  const { user, temporaryPassword } = await userService.createUser(req.user, req.body, req.files, req.ip);
  const data = temporaryPassword ? { ...user, temporaryPassword } : user;
  sendSuccess(res, { data, message: 'User created', status: 201 });
});

exports.update = asyncHandler(async (req, res) => {
  const user = await userService.updateUser(req.user, req.params.id, req.body, req.files, req.ip);
  sendSuccess(res, { data: user, message: 'User updated' });
});

exports.setStatus = asyncHandler(async (req, res) => {
  const user = await userService.setStatus(req.user, req.params.id, req.body.status, req.ip);
  sendSuccess(res, { data: user, message: 'User status updated' });
});

exports.resetPassword = asyncHandler(async (req, res) => {
  const { temporaryPassword } = await userService.resetPassword(req.user, req.params.id, req.body, req.ip);
  sendSuccess(res, { data: temporaryPassword ? { temporaryPassword } : null, message: 'Password reset' });
});

exports.remove = asyncHandler(async (req, res) => {
  await userService.deleteUser(req.user, req.params.id, req.ip);
  sendSuccess(res, { message: 'User deleted' });
});

exports.document = asyncHandler(async (req, res) => {
  const fullPath = await userService.getDocumentPath(req.user, req.params.id, req.params.type);
  res.sendFile(fullPath, {
    headers: { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  });
});
