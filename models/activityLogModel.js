const { DataTypes } = require('sequelize');
const sequelize = require('../config/db');

const appendOnly = () => {
  throw new Error('Activity logs are append only');
};

const ActivityLog = sequelize.define(
  'ActivityLog',
  {
    id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
    actorId: { type: DataTypes.UUID, allowNull: true }, // empty = done by the system. FK is in associations.js
    module: { type: DataTypes.STRING(50), allowNull: false },
    action: { type: DataTypes.STRING(50), allowNull: false },
    entityType: { type: DataTypes.STRING(50), allowNull: true },
    entityId: { type: DataTypes.UUID, allowNull: true },
    message: { type: DataTypes.TEXT, allowNull: false },
    meta: { type: DataTypes.JSONB, allowNull: true },
    ip: { type: DataTypes.STRING(64), allowNull: true },
  },
  {
    tableName: 'activity_logs',
    underscored: true,
    updatedAt: false, // append only: only createdAt exists
    indexes: [{ fields: ['actor_id'] }, { fields: ['module'] }, { fields: ['created_at'] }],
    hooks: {
      beforeUpdate: appendOnly,
      beforeBulkUpdate: appendOnly,
      beforeDestroy: appendOnly,
      beforeBulkDestroy: appendOnly,
    },
  }
);

module.exports = ActivityLog;
