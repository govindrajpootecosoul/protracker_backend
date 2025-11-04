const { Router } = require('express');
const { body } = require('express-validator');
const auth = require('../middleware/auth');
const roleCheck = require('../middleware/roleCheck');
const projectController = require('../controllers/projectController');

const router = Router();

// All project routes require authentication
router.use(auth.requireAuth);

// Validation rules
const projectValidation = [
  body('name').isLength({ min: 2, max: 200 }).withMessage('Name must be 2-200 characters'),
  body('description').optional().isLength({ max: 2000 }).withMessage('Description max 2000 characters'),
  body('brandId').isMongoId().withMessage('Valid brand ID required'),
];

// Routes
router.get('/brand/:brandId', projectController.getProjectsByBrand);
router.get('/:id', projectController.getProjectById);
router.post('/', roleCheck.requireUserOrAdmin, projectValidation, projectController.createProject);
router.put('/:id', projectController.updateProject);
router.delete('/:id', projectController.deleteProject);
router.get('/:id/tasks', projectController.getProjectById); // Tasks are included in getProjectById
router.get('/:id/stats', projectController.getProjectStats);
router.put('/:id/progress', projectController.updateProjectProgress);

module.exports = router;
