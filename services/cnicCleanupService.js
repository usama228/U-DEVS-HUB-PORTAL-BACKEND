const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const sequelize = require('../config/db');
const storage = require('../config/storage');
const User = require('../models/userModel');
const { logActivity } = require('../utils/activityLogger');

const KEEP_MONTHS = 1;

const deleteFile = async (name) => {
  if (!name) return;
  try {
    await fs.promises.unlink(path.join(storage.privateDir, path.basename(name)));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err; // already gone is fine
  }
};

// Permanently delete CNIC images 1 month after a user was deleted or deactivated.
// Active users are never touched. Returns how many users were cleaned.
exports.removeExpiredCnicImages = async (now = new Date()) => {
  const cutoff = new Date(now);
  cutoff.setMonth(cutoff.getMonth() - KEEP_MONTHS);

  const expired = {
    [Op.and]: [
      { [Op.or]: [{ cnicFrontPath: { [Op.ne]: null } }, { cnicBackPath: { [Op.ne]: null } }] },
      {
        [Op.or]: [
          { deletedAt: { [Op.lte]: cutoff } },
          { status: 'inactive', deactivatedAt: { [Op.lte]: cutoff } },
        ],
      },
    ],
  };

  const candidates = await User.findAll({ where: expired, attributes: ['id'], paranoid: false });
  let cleaned = 0;
  for (const { id } of candidates) {
    try {
      await sequelize.transaction(async (t) => {
        // Check again under a lock: the user may have been reactivated a moment ago
        const user = await User.findOne({
          where: { [Op.and]: [{ id }, expired] },
          paranoid: false,
          transaction: t,
          lock: t.LOCK.UPDATE,
        });
        if (!user) return;
        // Files first: if this fails, the names stay in the database and the next run tries again
        await deleteFile(user.cnicFrontPath);
        await deleteFile(user.cnicBackPath);
        await user.update({ cnicFrontPath: null, cnicBackPath: null }, { transaction: t, validate: false, paranoid: false });
        await logActivity(
          {
            actor: null,
            module: 'users',
            action: 'cnic_cleanup',
            entityType: 'User',
            entityId: user.id,
            message: `Deleted expired CNIC images of user: ${user.fullName}`,
          },
          t
        );
        cleaned += 1;
      });
    } catch (err) {
      console.error(`CNIC clean-up failed for user ${id}:`, err.message); // the others still run
    }
  }
  return cleaned;
};
