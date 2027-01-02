const { DataTypes } = require('sequelize');
const bcrypt = require('bcrypt');
const sequelize = require('../config/db');

// ---------------------------------------------------------------------------
// Constants (spec: section 4 "Database models" and section 7 "Auth")
// ---------------------------------------------------------------------------
const BCRYPT_COST = 12;
const ROLES = ['admin', 'hr', 'instructor', 'student', 'customer'];
const INTERESTS = ['services', 'courses', 'both'];
const CNIC_REGEX = /^\d{5}-\d{7}-\d{1}$|^\d{13}$/;
const PHONE_REGEX = /^(03\d{9}|\+92\d{10})$/;

// ---------------------------------------------------------------------------
// Model
// ---------------------------------------------------------------------------
const User = sequelize.define(
  'User',
  {
    // All primary keys are UUID (spec section 4)
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },

    // No default on purpose: the admin form picks it, public sign-up forces 'customer'.
    role: {
      type: DataTypes.ENUM(...ROLES),
      allowNull: false,
      validate: {
        isIn: { args: [ROLES], msg: `Role must be one of: ${ROLES.join(', ')}` },
      },
    },

    fullName: {
      type: DataTypes.STRING(255),
      allowNull: false,
      validate: { notEmpty: true },
    },

    // Unique + always stored lowercase
    email: {
      type: DataTypes.STRING(255),
      allowNull: false,
      unique: true,
      validate: { isEmail: true },
      set(value) {
        this.setDataValue('email', typeof value === 'string' ? value.trim().toLowerCase() : value);
      },
    },

    // Only the bcrypt hash is stored. The plain password never touches the model.
    passwordHash: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },

    phone: {
      type: DataTypes.STRING(15),
      allowNull: true,
      validate: {
        is: {
          args: [PHONE_REGEX],
          msg: 'Phone must look like 03001234567 or +923001234567.',
        },
      },
    },

    // Students only
    guardianPhone: {
      type: DataTypes.STRING(15),
      allowNull: true,
      validate: {
        is: {
          args: [PHONE_REGEX],
          msg: 'Guardian phone must look like 03001234567 or +923001234567.',
        },
      },
    },

    linkedinUrl: {
      type: DataTypes.STRING(500),
      allowNull: true,
      validate: { isUrl: true, len: { args: [0, 500], msg: 'LinkedIn URL is too long' } },
    },

    // Always stored with dashes, so one CNIC cannot be registered in two formats
    cnicNumber: {
      type: DataTypes.STRING(15),
      allowNull: true,
      unique: true,
      set(value) {
        const text = typeof value === 'string' ? value.trim() : value;
        this.setDataValue('cnicNumber', /^\d{13}$/.test(text) ? text.replace(/^(\d{5})(\d{7})(\d)$/, '$1-$2-$3') : text);
      },
      validate: {
        is: {
          args: [CNIC_REGEX],
          msg: 'CNIC must be XXXXX-XXXXXXX-X or 13 digits.',
        },
      },
    },

    // Private file locations (never served as public static files, never
    // returned by the API; see toSafeJSON below).
    photoPath: { type: DataTypes.STRING(500), allowNull: true },
    cnicFrontPath: { type: DataTypes.STRING(500), allowNull: true },
    cnicBackPath: { type: DataTypes.STRING(500), allowNull: true },

    // Clients only
    companyName: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    interest: {
      type: DataTypes.ENUM(...INTERESTS),
      allowNull: true,
    },

    status: {
      type: DataTypes.ENUM('active', 'inactive'),
      allowNull: false,
      defaultValue: 'active',
      validate: {
        isIn: { args: [['active', 'inactive']], msg: 'Status must be active or inactive.' },
      },
    },

    // CNIC images are deleted 1 month after this date (cnicCleanupService)
    deactivatedAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },

    // Login protection: 5 failed attempts locks the account for 15 minutes
    failedLoginCount: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    lockedUntil: {
      type: DataTypes.DATE,
      allowNull: true,
    },

    // Bump this to force logout everywhere (password reset, deactivate).
    // The JWT carries it; if the DB value differs the token is rejected.
    tokenVersion: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },

    lastLoginAt: {
      type: DataTypes.DATE,
      allowNull: true,
    },

    // Which admin created this account (self reference)
    createdBy: {
      type: DataTypes.UUID,
      allowNull: true,
      references: { model: 'users', key: 'id' },
      onDelete: 'RESTRICT',
      onUpdate: 'CASCADE',
    },
  },
  {
    tableName: 'users',
    underscored: true, // fullName -> full_name in the table
    timestamps: true, // createdAt, updatedAt
    paranoid: true, // delete = set deletedAt (soft delete)

    // passwordHash is excluded from every query unless you ask for it.
    defaultScope: {
      attributes: { exclude: ['passwordHash'] },
    },
    scopes: {
      // Use only where the hash is needed, e.g. login:
      //   User.scope('withPassword').findOne({ where: { email } })
      withPassword: {},
    },

    indexes: [{ fields: ['role'] }, { fields: ['status'] }, { fields: ['created_by'] }],

    // Rules that depend on more than one field (spec section 9, "Users")
    validate: {
      roleRequirements() {
        if (this.role !== 'student' && this.role !== 'instructor') return;

        const missing = [];
        if (!this.cnicNumber) missing.push('cnicNumber');
        if (!this.linkedinUrl) missing.push('linkedinUrl');
        // Images are needed once, when the person gets this role. After that nobody is asked
        // again, even if the CNIC images were cleaned up while the account was inactive.
        if (this.isNewRecord || this.changed('role')) {
          if (!this.photoPath) missing.push('photo');
          if (!this.cnicFrontPath) missing.push('cnicFront');
          if (!this.cnicBackPath) missing.push('cnicBack');
        }
        if (this.role === 'student' && !this.guardianPhone) missing.push('guardianPhone');

        if (missing.length) {
          throw new Error(`Required for ${this.role}: ${missing.join(', ')}`);
        }
      },
    },
  }
);

// ---------------------------------------------------------------------------
// Password helpers (hashing is explicit, not hidden in hooks)
// ---------------------------------------------------------------------------
User.hashPassword = (plainPassword) => bcrypt.hash(plainPassword, BCRYPT_COST);

User.prototype.checkPassword = function (plainPassword) {
  if (!this.passwordHash) {
    throw new Error("passwordHash not loaded. Query with User.scope('withPassword').");
  }
  return bcrypt.compare(plainPassword, this.passwordHash);
};

// ---------------------------------------------------------------------------
// Small instance helpers used by the auth middleware and login
// ---------------------------------------------------------------------------
User.prototype.isActive = function () {
  return this.status === 'active';
};

User.prototype.isLocked = function () {
  return !!this.lockedUntil && this.lockedUntil > new Date();
};

User.prototype.isAdmin = function () {
  return this.role === 'admin';
};

// ---------------------------------------------------------------------------
// Output shaping (spec section 7 "Masking" and section 8 "Roles")
// ---------------------------------------------------------------------------
// 35202-1234567-0  ->  35202-xxxxx-0
User.maskCnic = (cnic) => {
  if (!cnic) return null;
  const digits = String(cnic).replace(/-/g, '');
  return `${digits.slice(0, 5)}-xxxxx-${digits.slice(-1)}`;
};

// Use this instead of res.json(user). It decides what each viewer may see.
//   viewerRole: role of the person making the request
//   detail:     true for GET /users/:id, false for lists
User.prototype.toSafeJSON = function (viewerRole, { detail = false } = {}) {
  // toJSON() returns a COPY. (get({ plain: true }) returns the instance's own
  // data, so deleting fields from it would change the real user object.)
  const data = this.toJSON();

  // Never leave the server
  delete data.passwordHash;
  delete data.tokenVersion;

  // Do not expose file locations; only say whether a file exists
  data.hasPhoto = !!data.photoPath;
  data.hasCnicFront = !!data.cnicFrontPath;
  data.hasCnicBack = !!data.cnicBackPath;
  delete data.photoPath;
  delete data.cnicFrontPath;
  delete data.cnicBackPath;

  if (viewerRole === 'admin') {
    // Admin: full CNIC only on the detail page, masked in lists
    if (!detail) data.cnicNumber = User.maskCnic(data.cnicNumber);
  } else {
    // Everyone else: no CNIC and no guardian phone
    delete data.cnicNumber;
    delete data.guardianPhone;
  }

  return data;
};

module.exports = User;
module.exports.ROLES = ROLES;
module.exports.INTERESTS = INTERESTS;
module.exports.PATTERNS = { CNIC_REGEX, PHONE_REGEX };
