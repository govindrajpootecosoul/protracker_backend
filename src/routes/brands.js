const { Router } = require('express');
const { body } = require('express-validator');
const auth = require('../middleware/auth');
const roleCheck = require('../middleware/roleCheck');
const brandController = require('../controllers/brandController');

const router = Router();

// All brand routes require authentication
router.use(auth.requireAuth);

// Validation rules - company and department required only for superadmin
const brandValidation = [
  body('name').isLength({ min: 2, max: 100 }).withMessage('Name must be 2-100 characters'),
  body('description').optional().isLength({ max: 1000 }).withMessage('Description max 1000 characters'),
];

// Routes
router.get('/', brandController.getAllBrands);
router.get('/:id', brandController.getBrandById);
// Only admin and superadmin can create brands (users cannot create brands)
router.post('/', roleCheck.requireAdmin, brandValidation, brandController.createBrand);
router.put('/:id', roleCheck.requireUserOrAdmin, brandController.updateBrand);
router.delete('/:id', roleCheck.requireUserOrAdmin, brandController.deleteBrand);
router.get('/:id/projects', brandController.getBrandById); // Projects are included in getBrandById
router.get('/:id/members', brandController.getBrandMembers);
router.post('/:id/members', roleCheck.requireUserOrAdmin, body('userId').notEmpty(), brandController.addBrandMember);
router.delete('/:id/members/:userId', roleCheck.requireUserOrAdmin, brandController.removeBrandMember);

module.exports = router;
