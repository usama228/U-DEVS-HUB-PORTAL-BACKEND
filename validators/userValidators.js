const { body, param, query } = require('express-validator');
const User = require('../models/userModel');

const { ROLES, PATTERNS } = User;
const optional = { values: 'falsy' }; // '' from a form counts as "not sent"

const idParam = param('id').isUUID().withMessage('Invalid user id');

// Fields shared by create and update
const profileFields = [
  body('role').optional(optional).isIn(ROLES).withMessage(`Role must be one of: ${ROLES.join(', ')}`),
  body('phone').optional(optional).trim().matches(PATTERNS.PHONE_REGEX).withMessage('Phone must look like 03001234567 or +923001234567'),
  body('guardianPhone').optional(optional).trim().matches(PATTERNS.PHONE_REGEX).withMessage('Guardian phone must look like 03001234567 or +923001234567'),
  body('linkedinUrl').optional(optional).trim().isURL({ protocols: ['http', 'https'], require_protocol: true }).withMessage('LinkedIn URL must start with http:// or https://'),
  body('cnicNumber').optional(optional).trim().matches(PATTERNS.CNIC_REGEX).withMessage('CNIC must be XXXXX-XXXXXXX-X or 13 digits'),
  body('companyName').optional(optional).trim().isLength({ max: 255 }).withMessage('Company name is too long'),
];

// bcrypt only reads the first 72 bytes, so longer passwords are rejected
const passwordRule = body('password')
  .optional(optional)
  .isString()
  .isLength({ min: 8, max: 72 })
  .withMessage('Password must be 8 to 72 characters');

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
  passwordRule,
  ...profileFields,
];

exports.updateUserRules = [
  idParam,
  body('fullName').optional().trim().notEmpty().withMessage('Full name cannot be empty').isLength({ max: 255 }),
  body('email').optional().trim().isEmail().withMessage('A valid email is required').isLength({ max: 255 }),
  body('password').not().exists().withMessage('Passwords cannot be changed here. Use the reset-password endpoint.'),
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
