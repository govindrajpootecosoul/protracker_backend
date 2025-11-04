const { Router } = require('express');
const { body } = require('express-validator');
const auth = require('../middleware/auth');
const roleCheck = require('../middleware/roleCheck');
const upload = require('../middleware/upload');
const User = require('../models/User');
const ctrl = require('../controllers/authController');

const router = Router();

// Validation rules
const emailRule = body('email').isEmail().withMessage('Valid email required');
const passwordRule = body('password').isLength({ min: 8 }).withMessage('Password min 8 chars');

router.post('/register', [emailRule, passwordRule, body('name').isLength({ min: 2 })], ctrl.register);
router.post('/signup', [emailRule, passwordRule, body('name').isLength({ min: 2 })], ctrl.register); // Alias for register
router.post('/login', [emailRule, passwordRule], ctrl.login);
router.post('/refresh-token', ctrl.refreshToken);
router.post('/forgot-password', [emailRule], ctrl.forgotPassword);
router.post('/reset-password', [emailRule, passwordRule, body('token').notEmpty()], ctrl.resetPassword);
router.post('/invite', auth.requireAuth, ctrl.inviteUser);
router.post('/accept-invitation', ctrl.verifyInvitation);
// In-app invitation endpoints
router.get('/invitation', auth.requireAuth, ctrl.getMyInvitation);
router.post('/invitation/accept', auth.requireAuth, ctrl.acceptMyInvitation);
router.post('/invitation/dismiss', auth.requireAuth, ctrl.dismissMyInvitation);
router.post('/verify-email', ctrl.verifyEmail);
// Allow initial import without token if there are no admins yet; otherwise require admin
async function initialOrAdmin(req, res, next) {
  try {
    const adminCount = await User.countDocuments({ role: 'admin' });
    if (adminCount === 0) {
      return next();
    }
    return auth.requireAuth(req, res, () => roleCheck.requireAdmin(req, res, next));
  } catch (e) {
    return res.status(500).json({ success: false, message: 'Authorization check failed' });
  }
}

router.post('/import-employees', initialOrAdmin, upload.uploadSingle, ctrl.importEmployees);
router.get('/employees', auth.requireAuth, ctrl.listEmployees);
router.get('/me', auth.requireAuth, (req, res) => res.json({ success: true, message: 'OK', data: req.user }));
router.put('/profile', auth.requireAuth, (req, res) => res.status(501).json({ success: false, message: 'Not implemented' }));

module.exports = router;


