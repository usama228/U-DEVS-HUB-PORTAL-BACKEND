const express = require('express');
const authenticate = require('../middleware/authenticate');
const authorize = require('../middleware/authorize');
const uploadUserFiles = require('../middleware/upload');
const validate = require('../middleware/validate');
const rules = require('../validators/userValidators');
const ctrl = require('../controllers/userController');

const router = express.Router();

// Pipeline from the spec: authenticate -> authorize -> upload -> validate -> controller

router.get('/', authenticate, authorize('admin', 'hr'), rules.listUsersRules, validate, ctrl.list);
router.post('/', authenticate, authorize('admin'), uploadUserFiles, rules.createUserRules, validate, ctrl.create);

// Any logged-in user may ask; the service decides (admin/HR any file, others only their own photo)
router.get('/:id/documents/:type', authenticate, rules.documentRules, validate, ctrl.document);

router.patch('/:id/status', authenticate, authorize('admin'), rules.statusRules, validate, ctrl.setStatus);
router.post('/:id/reset-password', authenticate, authorize('admin'), rules.resetPasswordRules, validate, ctrl.resetPassword);

router.get('/:id', authenticate, authorize('admin', 'hr'), rules.idRules, validate, ctrl.get);
router.patch('/:id', authenticate, authorize('admin'), uploadUserFiles, rules.updateUserRules, validate, ctrl.update);
router.delete('/:id', authenticate, authorize('admin'), rules.idRules, validate, ctrl.remove);

module.exports = router;
