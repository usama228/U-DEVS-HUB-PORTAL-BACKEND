const ActivityLog = require('../models/activityLogModel');

// Call this INSIDE the same transaction as the change it describes.
// Never put passwords or other secrets in `message` or `meta`.
exports.logActivity = (
  { actor, module, action, entityType, entityId, message, meta = null, ip = null },
  transaction
) =>
  ActivityLog.create(
    { actorId: actor.id, module, action, entityType, entityId, message, meta, ip },
    { transaction }
  );
