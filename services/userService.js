const fs = require('fs');
const path = require('path');
const { Op } = require('sequelize');
const sequelize = require('../config/db');
const storage = require('../config/storage');
const User = require('../models/userModel');
const ActivityLog = require('../models/activityLogModel');
const ApiError = require('../utils/ApiError');
const { logActivity } = require('../utils/activityLogger');
const { generatePassword } = require('../utils/password');
const { parsePagination } = require('../utils/pagination');
const { removeStoredFile } = require('../utils/files');

// Fields an admin may set through the API. Passwords are NOT here on purpose.
const EDITABLE = ['fullName', 'email', 'phone', 'guardianPhone', 'linkedinUrl', 'cnicNumber', 'companyName', 'interest', 'role'];
const FILE_FIELDS = { photo: 'photoPath', cnicFront: 'cnicFrontPath', cnicBack: 'cnicBackPath' };
const DOCUMENT_COLUMNS = { photo: 'photoPath', 'cnic-front': 'cnicFrontPath', 'cnic-back': 'cnicBackPath' };

// ---------------------------------------------------------------- helpers

// Keep only editable fields. Trim text, and turn '' into null so empty form
// boxes never get stored as '' (that would break the unique CNIC rule).
const cleanBody = (body) => {
  const out = {};
  for (const key of EDITABLE) {
    if (body[key] === undefined) continue;
    let value = body[key];
    if (typeof value === 'string') {
      value = value.trim();
      if (value === '') value = null;
    }
    if (key === 'role' && value === null) continue; // an empty role box means "no change"
    out[key] = value;
  }
  return out;
};

// multer gives us file objects; we store only the random file NAME in the database.
const pathsFromFiles = (files = {}) => {
  const out = {};
  for (const [field, column] of Object.entries(FILE_FIELDS)) {
    if (files[field] && files[field][0]) out[column] = files[field][0].filename;
  }
  return out;
};

// Operations that can remove an admin take this lock first, so two of them never
// run at the same time. Without it, two admins deactivating each other at the same
// moment could deadlock or both succeed. The lock is released when the transaction ends.
const lockAdminChanges = (transaction) =>
  sequelize.query('SELECT pg_advisory_xact_lock(7001)', { transaction });

// Load a user and lock the row until the transaction ends (prevents two admins
// changing the same user at the same time).
const findForUpdate = async (id, transaction) => {
  const user = await User.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!user) throw new ApiError(404, 'USER_NOT_FOUND', 'User not found');
  return user;
};

// Spec: admins cannot deactivate or delete the LAST active admin.
// We lock all active admin rows first, so two admins cannot remove each other at once.
const assertNotLastActiveAdmin = async (target, transaction) => {
  if (target.role !== 'admin' || target.status !== 'active') return;
  const admins = await User.findAll({
    where: { role: 'admin', status: 'active' },
    attributes: ['id'],
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (admins.filter((a) => a.id !== target.id).length === 0) {
    throw new ApiError(409, 'LAST_ADMIN', 'You cannot remove the last active admin');
  }
};

const assertNotSelf = (actor, targetId, message) => {
  if (actor.id === targetId) throw new ApiError(403, 'CANNOT_MODIFY_SELF', message);
};

// ---------------------------------------------------------------- reads

exports.listUsers = async (viewer, query) => {
  const { page, limit, offset } = parsePagination(query);
  // Customers are shown under Services, so they are listed only when asked for
  const where = { role: query.role || { [Op.ne]: 'customer' } };
  if (query.status) where.status = query.status;
  if (query.q) {
    // Escape % _ and \ so a search for "50%" is not treated as a wildcard
    const term = `%${String(query.q).trim().replace(/[\\%_]/g, '\\$&')}%`;
    where[Op.or] = [{ fullName: { [Op.iLike]: term } }, { email: { [Op.iLike]: term } }];
  }
  const { rows, count } = await User.findAndCountAll({
    where,
    order: [['createdAt', 'DESC']],
    limit,
    offset,
  });
  return { items: rows.map((u) => u.toSafeJSON(viewer.role)), meta: { page, limit, total: count } };
};

exports.getUser = async (viewer, id) => {
  const user = await User.findByPk(id);
  if (!user) throw new ApiError(404, 'USER_NOT_FOUND', 'User not found');
  return user.toSafeJSON(viewer.role, { detail: true });
};

// Returns the file location; the controller streams it.
exports.getDocumentPath = async (viewer, id, type) => {
  // Admin and the owner see everything. HR sees photos only, never CNIC images.
  const allowed = viewer.role === 'admin' || viewer.id === id || (viewer.role === 'hr' && type === 'photo');
  if (!allowed) throw new ApiError(403, 'FORBIDDEN', 'You do not have permission to view this document');

  const user = await User.findByPk(id);
  if (!user) throw new ApiError(404, 'USER_NOT_FOUND', 'User not found');
  const fileName = user[DOCUMENT_COLUMNS[type]];
  if (!fileName) throw new ApiError(404, 'FILE_NOT_FOUND', 'No file uploaded');

  const fullPath = path.join(storage.privateDir, path.basename(fileName));
  if (!fs.existsSync(fullPath)) throw new ApiError(404, 'FILE_NOT_FOUND', 'File is missing on the server');
  return fullPath;
};

// ---------------------------------------------------------------- writes

exports.createUser = async (actor, body, files, ip) => {
  const data = { ...cleanBody(body), ...pathsFromFiles(files) };
  const givenPassword = body.password ? String(body.password) : null;
  const password = givenPassword || generatePassword();

  const user = await sequelize.transaction(async (t) => {
    const created = await User.create(
      { ...data, passwordHash: await User.hashPassword(password), createdBy: actor.id },
      { transaction: t }
    );
    await logActivity(
      {
        actor,
        module: 'users',
        action: 'create',
        entityType: 'User',
        entityId: created.id,
        message: `Created ${created.role} account: ${created.fullName}`,
        ip,
      },
      t
    );
    return created;
  });

  // The generated password is shown ONCE so the admin can share it. It is never stored or logged.
  return { user: user.toSafeJSON('admin', { detail: true }), temporaryPassword: givenPassword ? undefined : password };
};

exports.updateUser = async (actor, id, body, files, ip) => {
  const changes = { ...cleanBody(body), ...pathsFromFiles(files) };
  if (Object.keys(changes).length === 0) throw new ApiError(400, 'NO_CHANGES', 'Nothing to update');

  const replacedFiles = [];
  const user = await sequelize.transaction(async (t) => {
    if (changes.role) await lockAdminChanges(t);
    const target = await findForUpdate(id, t);

    if (changes.role && changes.role !== target.role) {
      assertNotSelf(actor, target.id, 'You cannot change your own role');
      await assertNotLastActiveAdmin(target, t); // demoting the last admin is blocked too
    }

    // Remember old files; they are deleted only AFTER the transaction commits.
    for (const column of Object.values(FILE_FIELDS)) {
      if (changes[column] && target[column]) replacedFiles.push(target[column]);
    }

    await target.update(changes, { transaction: t });
    await logActivity(
      {
        actor,
        module: 'users',
        action: 'update',
        entityType: 'User',
        entityId: target.id,
        message: `Updated user: ${target.fullName}`,
        meta: { changed: Object.keys(changes) }, // field names only, never values
        ip,
      },
      t
    );
    return target;
  });

  replacedFiles.forEach(removeStoredFile);
  return user.toSafeJSON('admin', { detail: true });
};

exports.setStatus = async (actor, id, status, ip) => {
  const user = await sequelize.transaction(async (t) => {
    if (status === 'inactive') await lockAdminChanges(t);
    const target = await findForUpdate(id, t);
    if (target.status === status) return target; // nothing to do

    if (status === 'inactive') {
      assertNotSelf(actor, target.id, 'You cannot deactivate your own account');
      await assertNotLastActiveAdmin(target, t);
      // tokenVersion + 1 logs the user out everywhere
      await target.update({ status, deactivatedAt: new Date(), tokenVersion: target.tokenVersion + 1 }, { transaction: t, validate: false });
    } else {
      await target.update({ status, deactivatedAt: null, failedLoginCount: 0, lockedUntil: null }, { transaction: t, validate: false });
    }

    await logActivity(
      {
        actor,
        module: 'users',
        action: 'status',
        entityType: 'User',
        entityId: target.id,
        message: `${status === 'active' ? 'Activated' : 'Deactivated'} user: ${target.fullName}`,
        ip,
      },
      t
    );
    return target;
  });
  return user.toSafeJSON('admin', { detail: true });
};

exports.resetPassword = async (actor, id, body, ip) => {
  // Spec: this is only for other users. Admins change their own password through /auth/change-password.
  assertNotSelf(actor, id, 'You cannot reset your own password here');

  const givenPassword = body.password ? String(body.password) : null;
  const password = givenPassword || generatePassword();

  await sequelize.transaction(async (t) => {
    const target = await findForUpdate(id, t);
    await target.update(
      {
        passwordHash: await User.hashPassword(password),
        tokenVersion: target.tokenVersion + 1, // forces logout everywhere
        failedLoginCount: 0,
        lockedUntil: null,
      },
      { transaction: t, validate: false }
    );
    await logActivity(
      {
        actor,
        module: 'users',
        action: 'reset_password',
        entityType: 'User',
        entityId: target.id,
        message: `Reset password for user: ${target.fullName}`, // the password itself is never logged
        ip,
      },
      t
    );
  });

  return { temporaryPassword: givenPassword ? undefined : password };
};

exports.deleteUser = async (actor, id, ip) => {
  assertNotSelf(actor, id, 'You cannot delete your own account');

  await sequelize.transaction(async (t) => {
    await lockAdminChanges(t);
    const target = await findForUpdate(id, t);
    await assertNotLastActiveAdmin(target, t);

    // "History" blocks deletion (spec). For now that means: they performed logged
    // actions, or they created other users.
    // TODO: when these models exist, also count enrollments, attendance, classes
    // (as instructor), candidates and service orders for this user.
    const [actions, createdUsers] = await Promise.all([
      ActivityLog.count({ where: { actorId: id }, transaction: t }),
      User.count({ where: { createdBy: id }, paranoid: false, transaction: t }),
    ]);
    if (actions > 0 || createdUsers > 0) {
      throw new ApiError(409, 'HAS_HISTORY', 'This user has history. Deactivate this user instead.');
    }

    await logActivity(
      {
        actor,
        module: 'users',
        action: 'delete',
        entityType: 'User',
        entityId: target.id,
        message: `Deleted user: ${target.fullName}`,
        ip,
      },
      t
    );
    await target.destroy({ transaction: t }); // soft delete (deletedAt)
  });
};
