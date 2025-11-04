const { Router } = require('express');
const auth = require('../middleware/auth');
const roleCheck = require('../middleware/roleCheck');
const exportController = require('../controllers/exportController');

const router = Router();

// All export routes require authentication
router.use(auth.requireAuth);

// Export routes
router.get('/projects/csv', exportController.exportProjectsCSV);
router.get('/projects/json', exportController.exportProjectsJSON);
router.get('/tasks/csv', exportController.exportTasksCSV);
router.get('/tasks/json', exportController.exportTasksJSON);
router.get('/brands/csv', roleCheck.requireUserOrAdmin, exportController.exportBrandsCSV);

module.exports = router;

