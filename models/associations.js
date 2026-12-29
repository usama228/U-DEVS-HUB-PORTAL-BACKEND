const User = require('./userModel');
const ActivityLog = require('./activityLogModel');

// The admin who created an account
User.belongsTo(User, { as: 'creator', foreignKey: 'createdBy' });
User.hasMany(User, { as: 'createdUsers', foreignKey: 'createdBy' });

// Who did an action (ON DELETE RESTRICT, as the spec requires)
User.hasMany(ActivityLog, { foreignKey: 'actorId', onDelete: 'RESTRICT' });
ActivityLog.belongsTo(User, { as: 'actor', foreignKey: 'actorId', onDelete: 'RESTRICT' });

// Add the other models' relations here as you build them.

module.exports = { User, ActivityLog };
