// Success format from the spec: { success, data, message, meta }
exports.sendSuccess = (res, { data = null, message = 'OK', meta, status = 200 } = {}) => {
  const body = { success: true, data, message };
  if (meta) body.meta = meta;
  return res.status(status).json(body);
};
