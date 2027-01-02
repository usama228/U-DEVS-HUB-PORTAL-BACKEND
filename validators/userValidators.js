const { body, param, query } = require('express-validator');
const User = require('../models/userModel');

const { ROLES, INTERESTS, PATTERNS } = User;
const optional = { values: 'falsy' }; // '' from a form counts as "not sent"

const idParam = param('id').isUUID().withMessage('Invalid user id');

// Fields shared by create and update
const roleMessage = `Role must be one of: ${ROLES.join(', ')}`;
const profileFields = [
  body('phone').optional(optional).trim().matches(PATTERNS.PHONE_REGEX).withMessage('Phone must look like 03001234567 or +923001234567'),
  body('guardianPhone').optional(optional).trim().matches(PATTERNS.PHONE_REGEX).withMessage('Guardian phone must look like 03001234567 or +923001234567'),
  body('linkedinUrl').optional(optional).trim().isURL({ protocols: ['http', 'https'], require_protocol: true }).withMessage('LinkedIn URL must start with http:// or https://').isLength({ max: 500 }).withMessage('LinkedIn URL is too long'),
  body('cnicNumber').optional(optional).trim().matches(PATTERNS.CNIC_REGEX).withMessage('CNIC must be XXXXX-XXXXXXX-X or 13 digits'),
  body('companyName').optional(optional).trim().isLength({ max: 255 }).withMessage('Company name is too long'),
  body('interest').optional(optional).isIn(INTERESTS).withMessage(`Interest must be one of: ${INTERESTS.join(', ')}`),
];

// bcrypt only reads the first 72 bytes, so longer passwords are rejected.
// Bytes, not characters: one Urdu letter or emoji takes 2 to 4 bytes.
const passwordRule = body('password')
  .optional(optional)
  .isString()
  .withMessage('Password must be text')
  .isLength({ min: 8 })
  .withMessage('Password must be at least 8 characters')
  .custom((value) => Buffer.byteLength(String(value)) <= 72)
  .withMessage('Password is too long');

exports.listUsersRules = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be 1 or more'),
  query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('limit must be between 1 and 100'),
  query('role').optional().isIn(ROLES).withMessage('Unknown role'),
  query('status').optional().isIn(['active', 'inactive']).withMessage('status must be active or inactive'),
  query('q').optional().isString().trim().isLength({ max: 100 }).withMessage('Search text is too long'),
];

exports.idRules = [idParam];

exports.createUserRules = [
  body('fullName').trim().notEmpty().withMessage('Full name is required').isLength({ max: 255 }),
  body('email').trim().isEmail().withMessage('A valid email is required').isLength({ max: 255 }),
  body('role').isIn(ROLES).withMessage(roleMessage),
  passwordRule,
  ...profileFields,
];

exports.updateUserRules = [
  idParam,
  body('fullName').optional().trim().notEmpty().withMessage('Full name cannot be empty').isLength({ max: 255 }),
  body('email').optional().trim().isEmail().withMessage('A valid email is required').isLength({ max: 255 }),
  body('password').not().exists().withMessage('Passwords cannot be changed here. Use the reset-password endpoint.'),
  body('role').optional(optional).isIn(ROLES).withMessage(roleMessage),
  body('passwordHash').not().exists().withMessage('Not allowed'),
  ...profileFields,
];

exports.statusRules = [
  idParam,
  body('status').isIn(['active', 'inactive']).withMessage('status must be active or inactive'),
];

exports.resetPasswordRules = [idParam, passwordRule];

exports.documentRules = [
  idParam,
  param('type').isIn(['photo', 'cnic-front', 'cnic-back']).withMessage('type must be photo, cnic-front or cnic-back'),
];
