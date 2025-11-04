const { Router } = require('express');
const { body } = require('express-validator');
const auth = require('../middleware/auth');
const roleCheck = require('../middleware/roleCheck');
const ctrl = require('../controllers/departmentController');

const router = Router();

router.use(auth.requireAuth);

// Allow superadmin and admin to fetch departments (for brand/project creation)
router.get('/', roleCheck.requireAdmin, ctrl.listDepartments);
router.post('/', roleCheck.requireSuperadmin, [body('name').isLength({ min: 2 }), body('company').notEmpty()], ctrl.createDepartment);

module.exports = router;



