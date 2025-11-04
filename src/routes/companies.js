const { Router } = require('express');
const { body } = require('express-validator');
const auth = require('../middleware/auth');
const roleCheck = require('../middleware/roleCheck');
const ctrl = require('../controllers/companyController');

const router = Router();

router.use(auth.requireAuth);

// Allow superadmin and admin to fetch companies (for brand/project creation)
router.get('/', roleCheck.requireAdmin, ctrl.listCompanies);
router.post('/', roleCheck.requireSuperadmin, [body('name').isLength({ min: 2 })], ctrl.createCompany);

module.exports = router;



